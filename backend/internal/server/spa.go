// Раздача встроенного SPA (frontend/dist) и fallback на index.html
// для клиентских маршрутов (/t/*, /s/:token/*).
package server

import (
	"io"
	"io/fs"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/web"
)

func (s *Server) mountSPA(r chi.Router) {
	dist, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		return // без dist SPA не монтируется (дев-режим: фронт на Vite)
	}
	files := http.FileServer(http.FS(dist))

	r.Get("/*", func(w http.ResponseWriter, req *http.Request) {
		path := strings.TrimPrefix(req.URL.Path, "/")
		if path != "" {
			if f, err := dist.Open(path); err == nil {
				f.Close()
				// имена ассетов хешированы — можно кэшировать навсегда
				if strings.HasPrefix(path, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				files.ServeHTTP(w, req)
				return
			}
		}
		// клиентский маршрут: отдаём index.html
		index, err := dist.Open("index.html")
		if err != nil {
			http.NotFound(w, req)
			return
		}
		defer index.Close()
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// index.html не кэшируем: после деплоя браузер должен подхватить новый бандл
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = io.Copy(w, index)
	})
}
