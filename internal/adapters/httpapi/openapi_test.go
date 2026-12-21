package httpapi

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"testing"
)

// packageDir returns the directory holding this test file, so lookups of
// sibling sources and of the module-root docs/ directory work from any
// working directory. This package sits three levels below the root
// (internal/adapters/httpapi).
func packageDir(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate openapi_test.go on disk")
	}
	return filepath.Dir(file)
}

// registeredRoutes parses this package's server.go, so docs/openapi.json is
// checked against the real route table and not against a copy of it. Any
// mux.HandleFunc entry with an explicit method and an /api/ path must appear
// in the spec; the two catch-alls ("/api/" 404 fallback and "/" static SPA
// handler) carry no method and are intentionally out of scope.
func registeredRoutes(t *testing.T) map[string]bool {
	t.Helper()
	source, err := os.ReadFile(filepath.Join(packageDir(t), "server.go"))
	if err != nil {
		t.Fatal(err)
	}
	pattern := regexp.MustCompile(`mux\.Handle(?:Func)?\("([A-Z]+) (/api/[^"]+)"`)
	routes := map[string]bool{}
	for _, match := range pattern.FindAllStringSubmatch(string(source), -1) {
		routes[match[1]+" "+match[2]] = true
	}
	if len(routes) == 0 {
		t.Fatal("no routes parsed from server.go: the extraction pattern is broken")
	}
	return routes
}

// bootstrapHandlerKeys extracts the exact top-level keys of the bootstrap
// response by parsing the write call in workspace.go, so the spec cannot
// promise a key the handler does not send, nor miss one it does.
func bootstrapHandlerKeys(t *testing.T) []string {
	t.Helper()
	return handlerWriteKeys(t, "func (s *Server) bootstrap(")
}

// handlerWriteKeys extracts the exact top-level keys of the map[string]any
// literal that the handler whose source starts with the given anchor writes
// via write(w, 200, ...). Both parsers read the real adapter source from
// disk, so a refactor that splits or renames the payload fails loudly here
// rather than drifting from the spec silently.
func handlerWriteKeys(t *testing.T, anchor string) []string {
	t.Helper()
	source, err := os.ReadFile(filepath.Join(packageDir(t), "workspace.go"))
	if err != nil {
		t.Fatal(err)
	}
	body := string(source)
	start := strings.Index(body, anchor)
	if start < 0 {
		t.Fatalf("handler %q not found in workspace.go", anchor)
	}
	end := strings.Index(body[start:], "\nfunc ")
	if end < 0 {
		// The handler may be the last function in the file.
		end = len(body) - start
	}
	handler := body[start : start+end]
	const callAnchor = "write(w, 200, "
	call := strings.Index(handler, callAnchor)
	if call < 0 {
		t.Fatalf("handler %q no longer calls write(w, 200, ...); update handlerWriteKeys", anchor)
	}
	const marker = "map[string]any{"
	open := strings.Index(handler[call:], marker)
	if open < 0 {
		t.Fatalf("handler %q no longer writes a map[string]any literal; update handlerWriteKeys", anchor)
	}
	open += call
	keys := []string{}
	entryStart := -1
	depth := 0
	for i := open + len(marker) - 1; i < len(handler); i++ {
		switch c := handler[i]; c {
		case '"':
			for i++; i < len(handler) && handler[i] != '"'; i++ {
				if handler[i] == '\\' {
					i++
				}
			}
		case '{':
			if depth == 0 {
				entryStart = i + 1
			}
			depth++
		case ',':
			if depth == 1 {
				keys = append(keys, handlerEntryKey(t, handler[entryStart:i]))
				entryStart = i + 1
			}
		case '}':
			depth--
			if depth == 0 {
				keys = append(keys, handlerEntryKey(t, handler[entryStart:i]))
				depth = -1 // sentinel: outer map closed
			}
		}
		if depth < 0 {
			break
		}
	}
	if depth >= 0 {
		t.Fatalf("unbalanced braces while parsing the write call of %q", anchor)
	}
	slices.Sort(keys)
	return keys
}

// handlerEntryKey pulls the map key off one top-level response entry.
func handlerEntryKey(t *testing.T, entry string) string {
	t.Helper()
	entry = strings.TrimSpace(entry)
	if entry == "" {
		t.Fatal("bootstrap map has an empty entry")
	}
	match := regexp.MustCompile(`^"([^"]+)"\s*:`).FindStringSubmatch(entry)
	if match == nil {
		t.Fatalf("cannot read the key of bootstrap entry %q", entry)
	}
	return match[1]
}

type openAPIDocument struct {
	Paths      map[string]map[string]json.RawMessage `json:"paths"`
	Components struct {
		Schemas map[string]json.RawMessage `json:"schemas"`
	} `json:"components"`
}

type openAPIObject struct {
	Required   []string                   `json:"required"`
	Properties map[string]json.RawMessage `json:"properties"`
}

// TestOpenAPI keeps docs/openapi.json honest against the HTTP adapter:
// every route registered in server.go must be documented, every documented
// route must exist in server.go, and the Bootstrap schema must list exactly
// the response keys the bootstrap handler writes. See the note in
// docs/architecture.md.
func TestOpenAPI(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join(packageDir(t), "..", "..", "..", "docs", "openapi.json"))
	if err != nil {
		t.Fatalf("read docs/openapi.json: %v", err)
	}
	var document openAPIDocument
	if err := json.Unmarshal(raw, &document); err != nil {
		t.Fatalf("docs/openapi.json is not valid JSON: %v", err)
	}
	routes := registeredRoutes(t)

	t.Run("every registered route is documented", func(t *testing.T) {
		for pattern := range routes {
			method, path, _ := strings.Cut(pattern, " ")
			operations, ok := document.Paths[path]
			if !ok {
				t.Errorf("route %q is registered in server.go but missing from docs/openapi.json", pattern)
				continue
			}
			if _, ok := operations[strings.ToLower(method)]; !ok {
				t.Errorf("route %q is registered in server.go but its %s operation is missing from docs/openapi.json", pattern, method)
			}
		}
	})

	t.Run("every documented route is registered", func(t *testing.T) {
		for path, operations := range document.Paths {
			if len(operations) == 0 {
				t.Fatalf("path %q in docs/openapi.json defines no operations", path)
			}
			for method := range operations {
				switch method {
				case "get", "post", "put", "patch", "delete":
				default:
					continue
				}
				if !routes[strings.ToUpper(method)+" "+path] {
					t.Errorf("docs/openapi.json declares %s %s but server.go registers no such route", strings.ToUpper(method), path)
				}
			}
		}
	})

	t.Run("bootstrap schema matches the handler", func(t *testing.T) {
		var schema openAPIObject
		if err := json.Unmarshal(document.Components.Schemas["Bootstrap"], &schema); err != nil {
			t.Fatal("Bootstrap component schema is unreadable")
		}
		got := sortedRawKeys(schema.Properties)
		want := bootstrapHandlerKeys(t)
		if !slices.Equal(got, want) {
			t.Fatalf("Bootstrap schema properties %v do not match the keys workspace.go writes %v", got, want)
		}
		for _, key := range got {
			if !slices.Contains(schema.Required, key) {
				t.Errorf("Bootstrap key %q is always written by the handler and must be listed in required", key)
			}
		}
	})

	t.Run("export schema matches the handler", func(t *testing.T) {
		// The Export schema is also the import request contract, so it gets
		// the same treatment as Bootstrap: pin the keys the export handler
		// actually writes.
		var schema openAPIObject
		if err := json.Unmarshal(document.Components.Schemas["Export"], &schema); err != nil {
			t.Fatal("Export component schema is unreadable")
		}
		got := sortedRawKeys(schema.Properties)
		want := handlerWriteKeys(t, "func (s *Server) export(")
		if !slices.Equal(got, want) {
			t.Fatalf("Export schema properties %v do not match the keys the export handler writes %v", got, want)
		}
		for _, key := range got {
			if !slices.Contains(schema.Required, key) {
				t.Errorf("Export key %q is always written by the handler and must be listed in required", key)
			}
		}
	})
}

// sortedRawKeys returns the property names of a schema's properties object,
// sorted, for set comparison against what a handler writes.
func sortedRawKeys(properties map[string]json.RawMessage) []string {
	keys := make([]string, 0, len(properties))
	for name := range properties {
		keys = append(keys, name)
	}
	slices.Sort(keys)
	return keys
}
