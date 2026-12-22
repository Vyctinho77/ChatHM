package aiaccess

import (
	"github.com/vyctinho77/chathm/backend/internal/conversations"
	"github.com/vyctinho77/chathm/backend/internal/realtime"
)

// Publisher entrega eventos em tempo real (satisfeito por *realtime.Hub).
type Publisher interface {
	Publish(typ string, data any, filter realtime.Filter)
}

// Attach liga o serviço às conversas e ao tempo real.
func (s *Service) Attach(convs *conversations.Service, pub Publisher) {
	s.convs, s.pub = convs, pub
}
