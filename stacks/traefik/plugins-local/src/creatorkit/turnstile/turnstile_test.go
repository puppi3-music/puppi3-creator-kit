package turnstile

// go test (here). Traefik's interpreter never loads a _test.go file.

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

const path = "https://site.test/members/api/send-magic-link/"

// cloudflare stands in for siteverify: it answers answer (a JSON body, or "" for a 500) and keeps what it was sent.
type cloudflare struct {
	server *httptest.Server
	got    []url.Values
}

func fakeCloudflare(t *testing.T, answer string) *cloudflare {
	t.Helper()
	cf := &cloudflare{}
	cf.server = httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Error(err)
		}
		cf.got = append(cf.got, r.PostForm)
		if answer == "" {
			rw.WriteHeader(http.StatusInternalServerError)
			return
		}
		rw.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(rw, answer)
	}))
	t.Cleanup(cf.server.Close)
	return cf
}

const yes = `{"success": true, "error-codes": [], "hostname": "site.test"}`

// ghost stands in for Ghost: it keeps the request it got.
type ghost struct {
	req  *http.Request
	body string
}

func (g *ghost) ServeHTTP(rw http.ResponseWriter, r *http.Request) {
	g.req = r
	b, _ := io.ReadAll(r.Body)
	g.body = string(b)
	rw.WriteHeader(http.StatusCreated)
}

func middleware(t *testing.T, config *Config, g *ghost) http.Handler {
	t.Helper()
	t.Setenv("TURNSTILE_SECRET_KEY", " the-secret ")
	h, err := New(context.Background(), g, config, "turnstile")
	if err != nil {
		t.Fatal(err)
	}
	return h
}

// send sends one request through the middleware, with headers, and gives the response.
func send(h http.Handler, method string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(`{"email":"someone@example.com"}`))
	req.RemoteAddr = "203.0.113.9:5000"
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// refused checks the answer is Ghost's kind of refusal (400, an errors list with a message), which Portal shows.
func refused(t *testing.T, rec *httptest.ResponseRecorder, g *ghost, says string) {
	t.Helper()
	if g.req != nil {
		t.Errorf("the request reached Ghost")
	}
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status %d, want 400", rec.Code)
	}
	var body struct {
		Errors []struct{ Message string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || len(body.Errors) != 1 {
		t.Fatalf("body %q isn't Ghost's errors list", rec.Body.String())
	}
	if !strings.Contains(body.Errors[0].Message, says) {
		t.Errorf("message %q, want it to say %q", body.Errors[0].Message, says)
	}
}

func TestAPersonGetsThrough(t *testing.T) {
	cf := fakeCloudflare(t, yes)
	g := &ghost{}
	h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL}, g)
	rec := send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": " a-token ", "X-Real-Ip": "198.51.100.7"})
	if rec.Code != http.StatusCreated || g.req == nil {
		t.Fatalf("status %d, Ghost reached: %v", rec.Code, g.req != nil)
	}
	if g.body != `{"email":"someone@example.com"}` {
		t.Errorf("Ghost got the body %q", g.body)
	}
	if g.req.Header.Get("CF-Turnstile-Response") != "" {
		t.Errorf("the token went on to Ghost")
	}
	if len(cf.got) != 1 {
		t.Fatalf("Cloudflare asked %d times", len(cf.got))
	}
	form := cf.got[0]
	if form.Get("secret") != "the-secret" || form.Get("response") != "a-token" || form.Get("remoteip") != "198.51.100.7" {
		t.Errorf("Cloudflare was sent %v", form)
	}
}

func TestNoTokenIsRefusedWithoutAskingCloudflare(t *testing.T) {
	cf := fakeCloudflare(t, yes)
	g := &ghost{}
	h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL}, g)
	refused(t, send(h, http.MethodPost, nil), g, "wait for the check")
	refused(t, send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "  "}), g, "wait for the check")
	refused(t, send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": strings.Repeat("x", maxToken+1)}),
		g, "wait for the check")
	if len(cf.got) != 0 {
		t.Errorf("Cloudflare asked %d times", len(cf.got))
	}
}

func TestATokenCloudflareTurnsDown(t *testing.T) {
	for name, answer := range map[string]string{
		"bad token":     `{"success": false, "error-codes": ["invalid-input-response"]}`,
		"used twice":    `{"success": false, "error-codes": ["timeout-or-duplicate"]}`,
		"no error code": `{"success": false}`,
	} {
		t.Run(name, func(t *testing.T) {
			cf := fakeCloudflare(t, answer)
			g := &ghost{}
			h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL}, g)
			refused(t, send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token"}), g, "didn't pass")
		})
	}
}

func TestCloudflareCantBeAsked(t *testing.T) {
	for name, answer := range map[string]string{
		"server error":   "",
		"not JSON":       "<html>",
		"wrong secret":   `{"success": false, "error-codes": ["invalid-input-secret"]}`,
		"internal error": `{"success": false, "error-codes": ["internal-error"]}`,
	} {
		t.Run(name, func(t *testing.T) {
			cf := fakeCloudflare(t, answer)
			g := &ghost{}
			h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL}, g)
			refused(t, send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token"}), g, "try again in a minute")
		})
	}
	// nothing listening there at all
	cf := fakeCloudflare(t, yes)
	cf.server.Close()
	g := &ghost{}
	h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL, TimeoutSeconds: 2}, g)
	refused(t, send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token"}), g, "try again in a minute")
}

func TestTheVisitorsAddress(t *testing.T) {
	cf := fakeCloudflare(t, yes)
	h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: cf.server.URL}, &ghost{})
	// no X-Real-Ip (or one that isn't an address): the connecting address
	send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token"})
	send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token", "X-Real-Ip": "nobody"})
	send(h, http.MethodPost, map[string]string{"CF-Turnstile-Response": "a-token", "X-Real-Ip": " 2001:DB8::0:5 "})
	for i, want := range []string{"203.0.113.9", "203.0.113.9", "2001:db8::5"} {
		if got := cf.got[i].Get("remoteip"); got != want {
			t.Errorf("request %d: remoteip %q, want %q", i, got, want)
		}
	}
}

func TestTheSiteKeyIsAnsweredOnAGet(t *testing.T) {
	cf := fakeCloudflare(t, yes)
	g := &ghost{}
	h := middleware(t, &Config{SiteKey: " site-key ", VerifyURL: cf.server.URL}, g)
	rec := send(h, http.MethodGet, nil)
	if rec.Code != http.StatusOK || g.req != nil {
		t.Fatalf("status %d, Ghost reached: %v", rec.Code, g.req != nil)
	}
	var body struct {
		Turnstile struct{ SiteKey, Header string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Turnstile.SiteKey != "site-key" || body.Turnstile.Header != "CF-Turnstile-Response" {
		t.Errorf("answered %q", rec.Body.String())
	}
	if !strings.Contains(rec.Header().Get("Cache-Control"), "no-store") {
		t.Errorf("Cache-Control %q", rec.Header().Get("Cache-Control"))
	}
	if rec = send(h, http.MethodHead, nil); rec.Code != http.StatusOK || rec.Body.Len() != 0 {
		t.Errorf("HEAD: status %d, body %q", rec.Code, rec.Body.String())
	}
	if len(cf.got) != 0 {
		t.Errorf("Cloudflare asked %d times", len(cf.got))
	}
}

func TestOptionsGoesStraightOn(t *testing.T) {
	g := &ghost{}
	h := middleware(t, &Config{SiteKey: "site-key", VerifyURL: "http://192.0.2.1/"}, g)
	if send(h, http.MethodOptions, nil); g.req == nil {
		t.Errorf("OPTIONS didn't reach Ghost")
	}
}

func TestOtherNames(t *testing.T) {
	cf := fakeCloudflare(t, yes)
	g := &ghost{}
	t.Setenv("OTHER_SECRET", "other")
	h, err := New(context.Background(), g, &Config{
		SiteKey: "site-key", SecretEnv: "OTHER_SECRET", Header: "X-Human", IPHeader: "X-Visitor", VerifyURL: cf.server.URL,
	}, "turnstile")
	if err != nil {
		t.Fatal(err)
	}
	send(h, http.MethodPost, map[string]string{"X-Human": "a-token", "X-Visitor": "198.51.100.8"})
	if g.req == nil || len(cf.got) != 1 {
		t.Fatalf("Ghost reached: %v, Cloudflare asked %d times", g.req != nil, len(cf.got))
	}
	if cf.got[0].Get("secret") != "other" || cf.got[0].Get("remoteip") != "198.51.100.8" {
		t.Errorf("Cloudflare was sent %v", cf.got[0])
	}
}

func TestSettingsRefused(t *testing.T) {
	t.Setenv("TURNSTILE_SECRET_KEY", "the-secret")
	t.Setenv("EMPTY_SECRET", " ")
	for name, config := range map[string]*Config{
		"no site key":  {},
		"blank key":    {SiteKey: "  "},
		"empty secret": {SiteKey: "site-key", SecretEnv: "EMPTY_SECRET"},
		"no secret":    {SiteKey: "site-key", SecretEnv: "NOT_SET_ANYWHERE"},
	} {
		if _, err := New(context.Background(), http.NotFoundHandler(), config, "turnstile"); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}
