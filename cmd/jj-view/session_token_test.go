// Copyright 2026 Google LLC
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/brychanrobot/jj-view/internal/server"
)

func TestResolveDisableAuth(t *testing.T) {
	tests := []struct {
		name       string
		flagPassed bool
		flagValue  bool
		envValue   string
		want       bool
		wantErr    bool
	}{
		{name: "default false", want: false},
		{name: "env 1 enables", envValue: "1", want: true},
		{name: "env true enables", envValue: "TRUE", want: true},
		{name: "env yes enables", envValue: " yes ", want: true},
		{name: "env on enables", envValue: "on", want: true},
		{name: "env 0 disables", envValue: "0", want: false},
		{name: "env false disables", envValue: "false", want: false},
		{name: "flag false overrides env true", flagPassed: true, flagValue: false, envValue: "1", want: false},
		{name: "flag true overrides env false", flagPassed: true, flagValue: true, envValue: "0", want: true},
		{name: "invalid env fails", envValue: "maybe", wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := resolveDisableAuth(tc.flagPassed, tc.flagValue, tc.envValue)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error, got nil (result=%v)", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tc.want {
				t.Fatalf("resolveDisableAuth() = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestResolveSessionToken_PrecedenceAndPersistence(t *testing.T) {
	tempDir := t.TempDir()
	tokenFile := filepath.Join(tempDir, "nested", "session-token")

	// 1. DisableAuth returns empty token and does not touch token file
	tok, err := resolveSessionToken(sessionTokenOptions{
		DisableAuth:   true,
		FlagToken:     "flag-token",
		EnvToken:      "env-token",
		FlagTokenFile: tokenFile,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tok != "" {
		t.Fatalf("expected empty token when DisableAuth is true, got %q", tok)
	}
	if _, err := os.Stat(tokenFile); !os.IsNotExist(err) {
		t.Fatalf("token file should not be created when DisableAuth is true")
	}

	// 2. ReloadToken takes highest precedence
	tok, err = resolveSessionToken(sessionTokenOptions{
		ReloadToken:   "reload-token",
		FlagToken:     "flag-token",
		EnvToken:      "env-token",
		FlagTokenFile: tokenFile,
	})
	if err != nil || tok != "reload-token" {
		t.Fatalf("expected reload-token, got %q (err=%v)", tok, err)
	}

	// 3. FlagToken overrides EnvToken and TokenFile
	tok, err = resolveSessionToken(sessionTokenOptions{
		FlagToken:     "  flag-token  ",
		EnvToken:      "env-token",
		FlagTokenFile: tokenFile,
	})
	if err != nil || tok != "flag-token" {
		t.Fatalf("expected flag-token, got %q (err=%v)", tok, err)
	}

	// 4. EnvToken overrides TokenFile
	tok, err = resolveSessionToken(sessionTokenOptions{
		EnvToken:      "  env-token  ",
		FlagTokenFile: tokenFile,
	})
	if err != nil || tok != "env-token" {
		t.Fatalf("expected env-token, got %q (err=%v)", tok, err)
	}

	// 5. TokenFile creates and persists a random 64-char hex token across restarts
	firstTok, err := resolveSessionToken(sessionTokenOptions{
		FlagTokenFile: tokenFile,
	})
	if err != nil {
		t.Fatalf("failed to create token file: %v", err)
	}
	if len(firstTok) != 64 {
		t.Fatalf("expected 64-char hex token, got %q (len=%d)", firstTok, len(firstTok))
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(tokenFile)
		if err != nil {
			t.Fatalf("stat token file failed: %v", err)
		}
		if perm := info.Mode().Perm(); perm != 0o600 {
			t.Fatalf("token file permissions = %04o, want 0600", perm)
		}
	}

	// Re-reading returns the exact same token (even via EnvTokenFile)
	secondTok, err := resolveSessionToken(sessionTokenOptions{
		EnvTokenFile: tokenFile,
	})
	if err != nil {
		t.Fatalf("failed to reuse token file: %v", err)
	}
	if secondTok != firstTok {
		t.Fatalf("persisted token changed across reads: got %q, want %q", secondTok, firstTok)
	}

	// 6. Existing custom token file (e.g. mounted read-only secret) is honored without rewriting
	customFile := filepath.Join(tempDir, "readonly-token")
	if err := os.WriteFile(customFile, []byte("custom-mounted-secret\n"), 0o400); err != nil {
		t.Fatalf("write custom token file: %v", err)
	}
	customTok, err := resolveSessionToken(sessionTokenOptions{
		FlagTokenFile: customFile,
	})
	if err != nil || customTok != "custom-mounted-secret" {
		t.Fatalf("expected custom-mounted-secret, got %q (err=%v)", customTok, err)
	}
}

func TestFormatServerURL(t *testing.T) {
	tests := []struct {
		name    string
		opts    serverURLOptions
		want    string
		wantErr bool
	}{
		{
			name: "loopback default with token",
			opts: serverURLOptions{
				Host:         "127.0.0.1",
				BoundPort:    8080,
				SessionToken: "abc123",
			},
			want: "http://127.0.0.1:8080/?token=abc123",
		},
		{
			name: "wildcard 0.0.0.0 maps to 127.0.0.1 with public port",
			opts: serverURLOptions{
				Host:         "0.0.0.0",
				BoundPort:    8080,
				PublicPort:   8087,
				SessionToken: "abc123",
			},
			want: "http://127.0.0.1:8087/?token=abc123",
		},
		{
			name: "wildcard IPv6 maps to ::1",
			opts: serverURLOptions{
				Host:         "::",
				BoundPort:    8080,
				SessionToken: "abc123",
			},
			want: "http://[::1]:8080/?token=abc123",
		},
		{
			name: "explicit public URL with special token characters",
			opts: serverURLOptions{
				PublicURL:    "https://jj.example.com",
				Host:         "0.0.0.0",
				BoundPort:    8080,
				PublicPort:   8087,
				SessionToken: "a+b/c=d",
			},
			want: "https://jj.example.com/?token=a%2Bb%2Fc%3Dd",
		},
		{
			name: "no-auth omits token param",
			opts: serverURLOptions{
				Host:        "0.0.0.0",
				BoundPort:   8080,
				PublicPort:  8087,
				DisableAuth: true,
			},
			want: "http://127.0.0.1:8087/",
		},
		{
			name: "invalid public URL fails",
			opts: serverURLOptions{
				PublicURL: "ftp://example.com",
			},
			wantErr: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := formatServerURL(tc.opts)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error, got %q", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tc.want {
				t.Fatalf("formatServerURL() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestDisableAuthServerStartsWithoutToken(t *testing.T) {
	tempDir := t.TempDir()
	srv, err := server.NewServer(server.Config{
		Host:        "127.0.0.1",
		Port:        0,
		RepoRoot:    tempDir,
		UserDataDir: filepath.Join(tempDir, "data"),
		DisableAuth: true,
	})
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	if srv.SessionToken() != "" {
		t.Fatalf("expected empty session token when DisableAuth is true, got %q", srv.SessionToken())
	}

	if err := srv.Listen(); err != nil {
		t.Fatalf("Listen failed: %v", err)
	}
	go func() {
		_ = srv.Start()
	}()
	t.Cleanup(func() {
		_ = srv.Close(t.Context())
	})

	resp, err := http.Get("http://" + srv.Addr() + "/")
	if err != nil {
		t.Fatalf("GET / failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET / status = %d, want 200", resp.StatusCode)
	}

	rpcResp, err := http.Post("http://"+srv.Addr()+"/api/rpc", "application/json", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"system.info"}`))
	if err != nil {
		t.Fatalf("POST /api/rpc failed: %v", err)
	}
	defer rpcResp.Body.Close()
	if rpcResp.StatusCode != http.StatusOK {
		t.Fatalf("POST /api/rpc status = %d, want 200", rpcResp.StatusCode)
	}
}
