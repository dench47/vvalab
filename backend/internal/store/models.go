// Модели домена. payload/answer — jsonb, ходят как RawMessage:
// валидация содержимого — в internal/blocks, проверка ответов — в internal/check.
// Nullable-поля — указатели, чтобы JSON отдавал null без обёрток database/sql.
package store

import (
	"encoding/json"
	"time"
)

type Teacher struct {
	ID           int64
	Email        string
	PasswordHash string
	Name         string
	BrandName    string
	Tagline      string
	About        string
	Contacts     string
	PhotoURL     string
	TgChatID     int64 // куда бот шлёт уведомления (привязка через /start)
}

type Student struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	Token     string    `json:"token"`
	EntryCode string    `json:"entryCode"` // короткий код входа (альтернатива ссылке)
	AvatarURL string    `json:"avatarUrl"`
	Email     string    `json:"email"`
	Phone     string    `json:"phone"`
	Note      string    `json:"note"`
	Active    bool      `json:"active"`
	CreatedAt time.Time `json:"createdAt"`
}

type Course struct {
	ID          int64  `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Position    int    `json:"-"`
	Archived    bool   `json:"archived"`
	CoverURL    string `json:"coverUrl"` // обложка-плитка; пусто — монограмма
	FolderID    *int64 `json:"folderId,omitempty"` // папка, в которой лежит курс
}

// CourseFolder — папка с курсами (нейтральная плитка на странице «Курсы»).
type CourseFolder struct {
	ID        int64   `json:"id"`
	Name      string  `json:"name"`
	CoverURL  string  `json:"coverUrl"`
	CourseIDs []int64 `json:"courseIds"`
	Position  int     `json:"-"`
}

type Module struct {
	ID       int64  `json:"id"`
	CourseID int64  `json:"-"`
	Title    string `json:"title"`
	Position int    `json:"-"`
	// ParentID > 0 — это секция внутри модуля (курс → модуль → секция → урок).
	ParentID int64 `json:"parentId,omitempty"`
	// CoverURL — картинка раздела в списке карточек.
	CoverURL string `json:"coverUrl"`
}

type Lesson struct {
	ID        int64  `json:"id"`
	ModuleID  int64  `json:"-"`
	Title     string `json:"title"`
	Position  int    `json:"-"`
	Published bool   `json:"published"`
	// Лимит на прохождение урока в секундах (таймер ЕГЭ/TOEFL), 0 = без лимита.
	TimeLimitSec int `json:"timeLimitSec"`
	// CoverURL — картинка урока в списке раздела.
	CoverURL string `json:"coverUrl"`
	// Description — описание урока (окно «Редактировать урок»).
	Description string `json:"description"`
	// Tags — теги урока (возраст/уровень/тип/навыки/время/грамматика/лексика/функции/другое).
	Tags json.RawMessage `json:"tags,omitempty"`
	// Options — переключатели оформления (реакции на ответы, фон в уроке).
	Options json.RawMessage `json:"options,omitempty"`
}

type Block struct {
	ID       int64           `json:"id"`
	LessonID int64           `json:"-"`
	Type     string          `json:"type"`
	Payload  json.RawMessage `json:"payload"`
	Answer   json.RawMessage `json:"answer,omitempty"` // ученику не отдаётся
	Position int             `json:"-"`
	// Попыток у задания: 1 по умолчанию, 0 = без ограничений.
	MaxAttempts int `json:"maxAttempts"`
	// Блок из «Упражнений для ДЗ» (рабочая тетрадь урока), а не из ленты секций.
	Workbook bool `json:"workbook"`
	// Hidden — упражнение скрыто от ученика, но видно учителю.
	Hidden bool `json:"hidden"`
	// SplitWithPrev — упражнение стоит в развороте справа от предыдущего условия.
	SplitWithPrev bool `json:"splitWithPrev"`
	// Settings — настройки упражнения (автопроверка, время на выполнение).
	Settings json.RawMessage `json:"settings,omitempty"`
}

type Submission struct {
	ID             int64           `json:"id"`
	StudentID      int64           `json:"studentId"`
	LessonID       int64           `json:"lessonId"`
	BlockID        int64           `json:"blockId"`
	Attempt        int             `json:"attempt"`
	IsTeacher      bool            `json:"isTeacher"` // демо-ответ учителя за ученика
	Answer         json.RawMessage `json:"answer"`
	FieldResults   json.RawMessage `json:"fieldResults,omitempty"`
	FocusField     *int            `json:"focusField,omitempty"`
	MediaPath      string          `json:"-"`
	Status         string          `json:"status"` // pending|auto_ok|auto_fail|graded
	Score          *int            `json:"score"`
	TeacherComment *string         `json:"teacherComment"`
	CreatedAt      time.Time       `json:"createdAt"`
	CheckedAt      *time.Time      `json:"checkedAt"`
}

type Media struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Path      string    `json:"path"`
	OrigName  string    `json:"origName"`
	ByteSize  int64     `json:"byteSize"`
	CreatedAt time.Time `json:"createdAt"`
}
