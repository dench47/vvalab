// WebSocket комнаты класса: указка и присутствие в реальном времени.
package server

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"valschool/internal/auth"
)

const (
	wsWriteWait  = 10 * time.Second
	wsPongWait   = 60 * time.Second
	wsPingPeriod = 25 * time.Second
)

type classConn struct {
	hub       *classHub
	conn      *websocket.Conn
	classID   int64
	role      string
	studentID int64
	send      chan []byte
}

// callInfo — состояние звонка в комнате (переживает перезагрузку страницы участника).
type callInfo struct {
	URL         string `json:"url,omitempty"`
	CallID      string
	Kind        string
	StarterRole string
	Active      bool
}

// positionInfo — где сейчас ученик: урок/раздел или домашка. Нужно учителю,
// чтобы показывать «За мной» только когда ученик не там, где он.
type positionInfo struct {
	SectionIndex int    `json:"sectionIndex"`
	Tab          string `json:"tab"`
	LessonID     int64  `json:"lessonId"`
}

type classHub struct {
	mu        sync.RWMutex
	rooms     map[int64]map[*classConn]struct{}
	calls     map[int64]callInfo
	positions map[int64]map[int64]positionInfo
}

func newClassHub() *classHub {
	return &classHub{
		rooms:     map[int64]map[*classConn]struct{}{},
		calls:     map[int64]callInfo{},
		positions: map[int64]map[int64]positionInfo{},
	}
}

func (h *classHub) setCall(classID int64, ci callInfo) {
	h.mu.Lock()
	h.calls[classID] = ci
	h.mu.Unlock()
}

func (h *classHub) clearCall(classID int64) {
	h.mu.Lock()
	delete(h.calls, classID)
	h.mu.Unlock()
}

func (h *classHub) call(classID int64) (callInfo, bool) {
	h.mu.RLock()
	ci, ok := h.calls[classID]
	h.mu.RUnlock()
	return ci, ok
}

func (h *classHub) add(c *classConn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms[c.classID] == nil {
		h.rooms[c.classID] = map[*classConn]struct{}{}
	}
	h.rooms[c.classID][c] = struct{}{}
}

func (h *classHub) remove(c *classConn) {
	h.mu.Lock()
	if set := h.rooms[c.classID]; set != nil {
		delete(set, c)
		if len(set) == 0 {
			delete(h.rooms, c.classID)
			// в комнате никого — звонок больше не «висит»
			delete(h.calls, c.classID)
		}
	}
	hadPosition := false
	if c.role != "teacher" {
		if m := h.positions[c.classID]; m != nil {
			if _, ok := m[c.studentID]; ok {
				delete(m, c.studentID)
				hadPosition = true
			}
			if len(m) == 0 {
				delete(h.positions, c.classID)
			}
		}
	}
	h.mu.Unlock()
	if hadPosition {
		h.broadcast(c.classID, map[string]any{"type": "position-offline", "studentId": c.studentID})
	}
}

// setPosition — ученик сообщил, где он: запоминаем и рассылаем учителю.
func (h *classHub) setPosition(classID, studentID int64, pos positionInfo) {
	h.mu.Lock()
	if h.positions[classID] == nil {
		h.positions[classID] = map[int64]positionInfo{}
	}
	h.positions[classID][studentID] = pos
	h.mu.Unlock()
	h.broadcast(classID, map[string]any{
		"type": "position", "studentId": studentID,
		"sectionIndex": pos.SectionIndex, "tab": pos.Tab, "lessonId": pos.LessonID,
	})
}

// positionsOf — снимок позиций учеников для только что подключившегося учителя.
func (h *classHub) positionsOf(classID int64) []map[string]any {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make([]map[string]any, 0, len(h.positions[classID]))
	for sid, pos := range h.positions[classID] {
		out = append(out, map[string]any{
			"studentId": sid, "sectionIndex": pos.SectionIndex, "tab": pos.Tab, "lessonId": pos.LessonID,
		})
	}
	return out
}

func (h *classHub) broadcast(classID int64, payload any) {
	msg, err := json.Marshal(payload)
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.rooms[classID] {
		select {
		case c.send <- msg:
		default:
		}
	}
}

func (h *classHub) send(c *classConn, payload any) {
	msg, err := json.Marshal(payload)
	if err != nil {
		return
	}
	select {
	case c.send <- msg:
	default:
	}
}

// hasPupils — есть ли в комнате подключённые ученики.
func (h *classHub) hasPupils(classID int64) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.rooms[classID] {
		if c.role != "teacher" {
			return true
		}
	}
	return false
}

var classUpgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true
		}
		return strings.HasSuffix(origin, "://"+r.Host)
	},
}

func (s *Server) teacherClassWS(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	s.openClassWS(w, r, id, "teacher", 0)
}

func (s *Server) studentClassWS(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	s.openClassWS(w, r, id, "student", st.ID)
}

func (s *Server) openClassWS(w http.ResponseWriter, r *http.Request, classID int64, role string, studentID int64) {
	conn, err := classUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	c := &classConn{
		hub: s.classHub, conn: conn, classID: classID, role: role, studentID: studentID,
		send: make(chan []byte, 32),
	}
	s.classHub.add(c)
	go c.writePump()
	c.hub.send(c, map[string]any{"type": "hello", "role": role})
	if role == "teacher" {
		c.hub.send(c, map[string]any{"type": "positions", "positions": s.classHub.positionsOf(c.classID)})
	}
	if ci, ok := s.classHub.call(c.classID); ok {
		c.hub.send(c, map[string]any{
			"type": "call-state", "callId": ci.CallID, "kind": ci.Kind, "starterRole": ci.StarterRole, "active": ci.Active, "url": ci.URL,
		})
	}



	c.readPump(r, s)
	s.classHub.remove(c)
	close(c.send)

}

func (c *classConn) readPump(r *http.Request, s *Server) {
	c.conn.SetReadLimit(131072)
	_ = c.conn.SetReadDeadline(time.Now().Add(wsPongWait))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(wsPongWait))
		return nil
	})
	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		var msg struct {
			Type     string  `json:"type"`
			TargetID string  `json:"targetId"`
			Seconds  int     `json:"seconds"`
			Running  bool    `json:"running"`
			Action   string  `json:"action"`
			X        float64 `json:"x"`
			Y        float64 `json:"y"`
			Color    string  `json:"color"`
			Width    float64 `json:"width"`
			// «За мной»: учитель зовёт учеников в свой раздел
			SectionIndex int   `json:"sectionIndex"`
			Tab          string `json:"tab"`
			BlockID      int64 `json:"blockId"`
			LessonID     int64 `json:"lessonId"`
			// WebRTC-сигналинг звонка
			CallID    string          `json:"callId"`
			Kind      string          `json:"kind"`
			SDP       string          `json:"sdp"`
			Candidate json.RawMessage `json:"candidate"`
			Reconnect bool            `json:"reconnect"`
			URL       string          `json:"url"`
			Src       string          `json:"src"`
			Answer    json.RawMessage `json:"answer"`
			Strokes   json.RawMessage `json:"strokes"`
		}
		if json.Unmarshal(data, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "call-sync":
			// клиент только что подписался (страница домашки/после F5) — отдаём текущее состояние звонка
			if ci, ok := c.hub.call(c.classID); ok {
				c.hub.send(c, map[string]any{
					"type": "call-state", "callId": ci.CallID, "kind": ci.Kind, "starterRole": ci.StarterRole, "active": ci.Active, "url": ci.URL,
				})
			}
		case "positions":
			// учитель просит снимок позиций (после переподключения/перехода вкладки)
			if c.role == "teacher" {
				c.hub.send(c, map[string]any{"type": "positions", "positions": c.hub.positionsOf(c.classID)})
			}
		case "position":
			// ученик сообщает, где он сейчас (раздел урока / домашка), чтобы
			// учитель видел, нужна ли кнопка «За мной».
			if c.role != "student" {
				continue
			}
			tab := "lesson"
			if msg.Tab == "homework" {
				tab = "homework"
			}
			sec := msg.SectionIndex
			if sec < 0 {
				sec = 0
			}
			if sec > 999 {
				sec = 999
			}
			lessonID := msg.LessonID
			if lessonID < 0 {
				lessonID = 0
			}
			c.hub.setPosition(c.classID, c.studentID, positionInfo{SectionIndex: sec, Tab: tab, LessonID: lessonID})
		case "pointer", "attention":
			if c.role != "teacher" {
				continue
			}
			target := strings.TrimSpace(msg.TargetID)
			if target == "" || len(target) > 160 {
				continue
			}
			if !c.hub.hasPupils(c.classID) {
				c.hub.send(c, map[string]any{
					"type": "pointer-ack", "delivered": false, "targetId": target,
				})
				continue
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": msg.Type, "targetId": target, "delivered": true, "at": time.Now().UnixMilli(),
			})
		case "follow":
			// «За мной» — только учитель: перевести всех учеников в свой раздел
			if c.role != "teacher" {
				continue
			}
			if msg.SectionIndex < 0 || msg.SectionIndex > 999 {
				continue
			}
			if !c.hub.hasPupils(c.classID) {
				c.hub.send(c, map[string]any{
					"type": "pointer-ack", "delivered": false, "targetId": "follow",
				})
				continue
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "follow", "sectionIndex": msg.SectionIndex, "blockId": msg.BlockID, "lessonId": msg.LessonID, "tab": func() string { if msg.Tab == "homework" { return "homework" }; return "lesson" }(),
				"at": time.Now().UnixMilli(),
			})
		case "timer":
			if c.role != "teacher" {
				continue
			}
			sec := msg.Seconds
			if sec < 0 {
				sec = 0
			}
			if sec > 3600 {
				sec = 3600
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "timer", "seconds": sec, "running": msg.Running, "at": time.Now().UnixMilli(),
			})
		case "zoom":
			// приглашение во внешний Zoom: ссылку создаёт отправитель, остальные получают окно «Ответить»
			if msg.Action != "invite" && msg.Action != "accept" && msg.Action != "decline" {
				continue
			}
			if msg.CallID == "" || len(msg.CallID) > 64 {
				continue
			}
			u := strings.TrimSpace(msg.URL)
			if len(u) > 2048 || (u != "" && !strings.HasPrefix(u, "https://")) {
				continue
			}
			// состояние Zoom-звонка живёт в хабе: тот, кто подключился/перезагрузил
			// страницу позже, всё равно получит приглашение (а не только те, кто был онлайн)
			switch msg.Action {
			case "invite":
				c.hub.setCall(c.classID, callInfo{CallID: msg.CallID, Kind: "zoom", StarterRole: c.role, URL: u})
			case "accept":
				if ci, ok := c.hub.call(c.classID); ok && ci.CallID == msg.CallID {
					ci.Active = true
					c.hub.setCall(c.classID, ci)
				}
			case "decline":
				c.hub.clearCall(c.classID)
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "zoom", "role": c.role, "action": msg.Action, "callId": msg.CallID, "url": u,
				"at": time.Now().UnixMilli(),
			})
		case "rtc":
			// сигналинг видеосвязи: пересылаем всем в комнате, клиенты фильтруют по callId
			switch msg.Action {
			case "invite", "accept", "decline", "offer", "answer", "ice", "end", "busy", "rejoin":
			default:
				continue
			}
			if msg.CallID == "" || len(msg.CallID) > 64 {
				continue
			}
			kind := msg.Kind
			if kind != "video" && kind != "audio" {
				kind = "video"
			}
			// состояние звонка в комнате (для переподключения после F5)
			switch msg.Action {
			case "invite":
				c.hub.setCall(c.classID, callInfo{CallID: msg.CallID, Kind: kind, StarterRole: c.role})
			case "accept":
				if ci, ok := c.hub.call(c.classID); ok && ci.CallID == msg.CallID {
					ci.Active = true
					c.hub.setCall(c.classID, ci)
				}
			case "end", "decline":
				c.hub.clearCall(c.classID)
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "rtc", "role": c.role, "action": msg.Action, "callId": msg.CallID,
				"kind": kind, "sdp": msg.SDP, "candidate": msg.Candidate, "reconnect": msg.Reconnect, "at": time.Now().UnixMilli(),
			})
		case "draft":
			// черновик эссе: виден второй стороне сразу, но не считается сданной работой
			if msg.BlockID <= 0 || len(msg.Answer) == 0 || len(msg.Answer) > 200000 {
				continue
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "draft", "blockId": msg.BlockID, "studentId": c.studentID, "role": c.role,
				"answer": json.RawMessage(msg.Answer), "at": time.Now().UnixMilli(),
			})
		case "annotation":
			// рисунок поверх изображения: обе роли могут рисовать, состояние уходит всем
			src := strings.TrimSpace(msg.Src)
			if src == "" || len(src) > 500 || len(msg.Strokes) == 0 || len(msg.Strokes) > 500000 {
				continue
			}
			var strokes []json.RawMessage
			if json.Unmarshal(msg.Strokes, &strokes) != nil || len(strokes) > 2000 {
				continue
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "annotation", "src": src, "strokes": json.RawMessage(msg.Strokes),
				"at": time.Now().UnixMilli(),
			})
		case "board":
			if msg.Action != "start" && msg.Action != "move" && msg.Action != "clear" {
				continue
			}
			width := msg.Width
			if width <= 0 || width > 20 {
				width = 3
			}
			color := msg.Color
			if len(color) > 20 {
				color = "#12384a"
			}
			c.hub.broadcast(c.classID, map[string]any{
				"type": "board", "action": msg.Action, "x": msg.X, "y": msg.Y,
				"color": color, "width": width, "at": time.Now().UnixMilli(),
			})
		}
	}
}

func (c *classConn) writePump() {
	ticker := time.NewTicker(wsPingPeriod)
	defer ticker.Stop()
	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, nil)
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

// publishPointerFallback — POST-указатель (для отладки/не-WebSocket клиентов).
func (s *Server) publishPointerFallback(classID int64, target string) {
	s.classHub.broadcast(classID, map[string]any{
		"type": "pointer", "targetId": target, "at": time.Now().UnixMilli(),
	})
}
