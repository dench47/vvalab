// Хаб мгновенных событий: публикация в память, раздача клиентам по SSE.
// Инстанс один, поэтому Redis/Rabbit не нужны — in-memory достаточно.
package notify

import (
	"encoding/json"
	"sync"
)

// Event — событие для клиента: kind определяет, что обновить на фронте.
type Event struct {
	Kind string          `json:"kind"` // message|applications|review|graded
	Data json.RawMessage `json:"data"`
}

type Hub struct {
	mu   sync.Mutex
	subs map[string]map[chan Event]struct{} // topic → подписчики
}

func NewHub() *Hub {
	return &Hub{subs: map[string]map[chan Event]struct{}{}}
}

// Subscribe — канал событий топика (teacher или student:{id}).
func (h *Hub) Subscribe(topic string) chan Event {
	ch := make(chan Event, 16)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.subs[topic] == nil {
		h.subs[topic] = map[chan Event]struct{}{}
	}
	h.subs[topic][ch] = struct{}{}
	return ch
}

func (h *Hub) Unsubscribe(topic string, ch chan Event) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if set := h.subs[topic]; set != nil {
		delete(set, ch)
		if len(set) == 0 {
			delete(h.subs, topic)
		}
	}
}

// Publish — разослать событие всем подписчикам топика (неблокирующе).
func (h *Hub) Publish(topic string, ev Event) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[topic] {
		select {
		case ch <- ev:
		default: // медленный клиент не тормозит остальных
		}
	}
}
