// Package turnstile is a Traefik middleware (a local plugin, run by Traefik's Go interpreter) that asks Cloudflare
// Turnstile whether a request came from a person before it reaches Ghost: the sign-up and sign-in path
// (/members/api/send-magic-link/), which a bot can use to send "Confirm your subscription" mail to strangers.
//
// The page gets a fresh token from the Turnstile widget for each request and sends it in a header (default
// CF-Turnstile-Response; the kit theme's assets/kit/turnstile.js). Each one is checked with Cloudflare's siteverify,
// with the site's secret and the visitor's address (X-Real-Ip, which real-ip sets just before), and the request is
// refused unless Cloudflare says yes. A token works once, so a bot can't reuse one it got from a real page.
// A GET or HEAD on the same path answers the widget's site key (public), so the page needs no setting of its own:
// with the plugin off that path is Ghost's 404, and the page sends requests as they are.
// The secret is read from Traefik's environment (secretEnv, default TURNSTILE_SECRET_KEY), never from the dynamic
// file, so Traefik's dashboard doesn't show it.
package turnstile

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// Cloudflare's own address for checking a token
const siteverify = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

// Turnstile's tokens are at most 2048 characters
const maxToken = 2048

// Config is the middleware's settings. siteKey (the widget's public key) is required, and so is a secret in the
// environment variable secretEnv names.
type Config struct {
	SiteKey        string `json:"siteKey,omitempty"`
	SecretEnv      string `json:"secretEnv,omitempty"`
	Header         string `json:"header,omitempty"`
	IPHeader       string `json:"ipHeader,omitempty"`
	VerifyURL      string `json:"verifyURL,omitempty"`
	TimeoutSeconds int    `json:"timeoutSeconds,omitempty"`
}

// CreateConfig gives the default settings.
func CreateConfig() *Config {
	return &Config{}
}

type turnstile struct {
	next      http.Handler
	name      string
	siteKey   string
	secret    string
	header    string
	ipHeader  string
	verifyURL string
	client    *http.Client
	keyBody   []byte
}

// Cloudflare's answer (only what's used)
type verdict struct {
	Success    bool     `json:"success"`
	ErrorCodes []string `json:"error-codes"`
}

// New makes the middleware.
func New(ctx context.Context, next http.Handler, config *Config, name string) (http.Handler, error) {
	t := &turnstile{
		next:      next,
		name:      name,
		siteKey:   strings.TrimSpace(config.SiteKey),
		header:    "CF-Turnstile-Response",
		ipHeader:  "X-Real-Ip",
		verifyURL: siteverify,
	}
	if t.siteKey == "" {
		return nil, fmt.Errorf("%s: siteKey is empty", name)
	}
	env := strings.TrimSpace(config.SecretEnv)
	if env == "" {
		env = "TURNSTILE_SECRET_KEY"
	}
	t.secret = strings.TrimSpace(os.Getenv(env))
	if t.secret == "" {
		return nil, fmt.Errorf("%s: %s is empty in Traefik's environment", name, env)
	}
	if h := strings.TrimSpace(config.Header); h != "" {
		t.header = h
	}
	if h := strings.TrimSpace(config.IPHeader); h != "" {
		t.ipHeader = h
	}
	if u := strings.TrimSpace(config.VerifyURL); u != "" {
		t.verifyURL = u
	}
	timeout := 10
	if config.TimeoutSeconds > 0 {
		timeout = config.TimeoutSeconds
	}
	t.client = &http.Client{Timeout: time.Duration(timeout) * time.Second}
	body, err := json.Marshal(map[string]map[string]string{"turnstile": {"siteKey": t.siteKey, "header": t.header}})
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	t.keyBody = body
	return t, nil
}

func (t *turnstile) ServeHTTP(rw http.ResponseWriter, req *http.Request) {
	switch req.Method {
	case http.MethodGet, http.MethodHead:
		// the page asks for the site key; Ghost has nothing on this path for a GET
		rw.Header().Set("Content-Type", "application/json; charset=utf-8")
		rw.Header().Set("Cache-Control", "no-store")
		rw.WriteHeader(http.StatusOK)
		if req.Method == http.MethodGet {
			_, _ = rw.Write(t.keyBody)
		}
		return
	case http.MethodOptions:
		t.next.ServeHTTP(rw, req)
		return
	}
	token := strings.TrimSpace(req.Header.Get(t.header))
	if token == "" || len(token) > maxToken {
		refuse(rw, "Please wait for the check that you're not a bot, then try again.")
		return
	}
	ok, err := t.verify(req.Context(), token, t.visitor(req))
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s: couldn't ask Cloudflare: %v\n", t.name, err)
		refuse(rw, "We couldn't check that you're not a bot just now. Please try again in a minute.")
		return
	}
	if !ok {
		refuse(rw, "The check that you're not a bot didn't pass. Please reload the page and try again.")
		return
	}
	req.Header.Del(t.header)
	t.next.ServeHTTP(rw, req)
}

// verify asks Cloudflare about one token: true if it's a person's, an error if Cloudflare couldn't be asked.
func (t *turnstile) verify(ctx context.Context, token, ip string) (bool, error) {
	form := url.Values{}
	form.Set("secret", t.secret)
	form.Set("response", token)
	if ip != "" {
		form.Set("remoteip", ip)
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, t.verifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return false, err
	}
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := t.client.Do(r)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("siteverify answered %d", resp.StatusCode)
	}
	var v verdict
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&v); err != nil {
		return false, fmt.Errorf("siteverify's answer: %w", err)
	}
	for _, code := range v.ErrorCodes {
		// these are the site's own mistakes (a wrong or missing secret), not the visitor's
		if code == "missing-input-secret" || code == "invalid-input-secret" || code == "internal-error" {
			return false, fmt.Errorf("siteverify: %s", code)
		}
	}
	return v.Success, nil
}

// visitor is the address real-ip put in ipHeader, else the connecting one ("" if neither can be read).
func (t *turnstile) visitor(req *http.Request) string {
	if p := net.ParseIP(strings.TrimSpace(req.Header.Get(t.ipHeader))); p != nil {
		return p.String()
	}
	host, _, err := net.SplitHostPort(req.RemoteAddr)
	if err != nil {
		host = req.RemoteAddr
	}
	if p := net.ParseIP(host); p != nil {
		return p.String()
	}
	return ""
}

// refuse answers as Ghost does when it turns a request down (400, its errors list), so Portal shows the message.
func refuse(rw http.ResponseWriter, message string) {
	body, _ := json.Marshal(map[string][]map[string]string{
		"errors": {{"message": message, "type": "BadRequestError", "code": "TURNSTILE_FAILED"}},
	})
	rw.Header().Set("Content-Type", "application/json; charset=utf-8")
	rw.Header().Set("Cache-Control", "no-store")
	rw.WriteHeader(http.StatusBadRequest)
	_, _ = rw.Write(body)
}
