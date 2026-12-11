// Встроенный фронт (frontend/dist). На деве фронт раздаёт Vite (:5173),
// здесь — заглушка-плейсхолдер; прод-сборка подменяет dist целиком.
package web

import "embed"

//go:embed all:dist
var Dist embed.FS
