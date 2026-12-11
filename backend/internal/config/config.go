// Package config carrega a configuração da aplicação a partir de variáveis de ambiente.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env         string
	HTTPAddr    string
	LogLevel    slog.Level
	DatabaseURL string
	AutoMigrate bool
	// Conexões do pool do app com o banco (DB_MAX_CONNS / DB_MIN_CONNS). Vazio = padrão seguro para o pooler do Supabase (10 e 2).
	DBMaxConns, DBMinConns int

	// Origens do frontend autorizadas (CORS com credenciais).
	AllowedOrigins []string

	// Sessão
	SessionCookieName  string
	SessionTTL         time.Duration // validade de cada renovação da sessão (renova com o uso)
	SessionMaxLifetime time.Duration // teto desde o login (renovação deslizante)
	SessionIdle        time.Duration // expira após inatividade
	CookieSecure       bool
	RequireAdminMFA    bool
	RequireMFA         bool // REQUIRE_MFA: vale para todos os perfis (padrão: ligado fora de desenvolvimento)

	// Confiar em X-Forwarded-For/X-Real-IP (somente atrás de proxy reverso controlado).
	TrustProxyHeaders bool

	// Chave AES-256 (base64, 32 bytes) para segredos em repouso (MFA, sessão do WhatsApp).
	// Guardada fora do banco.
	EncryptionKey string
	// Chaveiro opcional para trocar a chave sem parar o sistema: "id:base64,id:base64" (a primeira cifra, todas decifram;
	// a ENCRYPTION_KEY original deve ter o id 1). Vazio = só a ENCRYPTION_KEY.
	EncryptionKeys string

	// Provedor do WhatsApp: "whatsmeow" (QR Code) ou "fake" (simulado, testes/dev).
	WhatsAppProvider string

	// Armazenamento S3 compatível (anexos).
	S3Endpoint  string
	S3Region    string
	S3Bucket    string
	S3AccessKey string
	S3SecretKey string
	S3UseSSL    bool

	// Anexos: "fs" (disco local, cifrado) ou "s3". Limite por arquivo e antivírus opcional (clamd).
	StorageDriver string
	StorageDir    string
	MaxAttachment int64 // bytes
	// HistoryMediaBudget: espaço total de anexos (bytes) até o qual PDFs do histórico do WhatsApp são baixados; 0 desliga.
	HistoryMediaBudget int64
	ClamAVAddr         string
	// Cadastro por conta própria (padrão desligado). Ligado, a conta nasce INATIVA e só entra após aprovação do admin.
	AllowSelfRegister bool
	WebDir            string // WEB_DIR: pasta do frontend compilado (servido pela própria API, mesma origem)
	SeedExampleData   bool   // SEED_EXAMPLE_DATA: cria segmentos de exemplo na primeira subida (só desenvolvimento)
	MetricsToken      string // METRICS_TOKEN: libera GET /metrics (vazio = desligado)
	SetupToken        string // SETUP_TOKEN: exigido na tela de configuração inicial (opcional)
	FFmpegBin         string // FFMPEG_BIN: caminho do ffmpeg (vazio = PATH)
	// Transcrição de mensagens de voz (whisper.cpp, local e gratuita). Desligada sem WHISPER_BIN e WHISPER_MODEL.
	WhisperBin         string // WHISPER_BIN: whisper-cli
	WhisperModel       string // WHISPER_MODEL: arquivo do modelo ggml
	WhisperLang        string // WHISPER_LANG: idioma (padrão pt)
	WhisperThreads     int    // WHISPER_THREADS: núcleos (padrão: metade)
	WhisperMaxSeconds  int    // WHISPER_MAX_SECONDS: áudios mais longos não são transcritos (padrão 600)
	WhisperMinFreeMB   int    // WHISPER_MIN_FREE_MB: só transcreve com esta memória livre (padrão 1000; -1 desliga a proteção)
	TranscriptTTLHours int    // TRANSCRIPT_TTL_HOURS: horas até o texto transcrito ser apagado (padrão 24; -1 = guarda para sempre)
	FFprobeBin         string // FFPROBE_BIN: caminho do ffprobe (vazio = PATH)
}

func (c Config) IsDevelopment() bool { return c.Env == "development" }

func Load() (Config, error) {
	cfg := Config{
		Env:               getenv("APP_ENV", "development"),
		HTTPAddr:          getenv("HTTP_ADDR", ":8080"),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		AutoMigrate:       getbool("AUTO_MIGRATE", false),
		AllowedOrigins:    splitList(getenv("ALLOWED_ORIGINS", "http://localhost:5173")),
		SessionCookieName: getenv("SESSION_COOKIE_NAME", "chathm_session"),
		CookieSecure:      getbool("COOKIE_SECURE", true),
		RequireAdminMFA:   getbool("REQUIRE_ADMIN_MFA", true),
		RequireMFA:        getbool("REQUIRE_MFA", getenv("APP_ENV", "development") != "development"),
		TrustProxyHeaders: getbool("TRUST_PROXY_HEADERS", false),
		EncryptionKey:     os.Getenv("ENCRYPTION_KEY"),
		EncryptionKeys:    os.Getenv("ENCRYPTION_KEYS"),
		WhatsAppProvider:  getenv("WHATSAPP_PROVIDER", "whatsmeow"),
		S3Endpoint:        os.Getenv("S3_ENDPOINT"),
		S3Region:          getenv("S3_REGION", "us-east-1"),
		S3Bucket:          os.Getenv("S3_BUCKET"),
		S3AccessKey:       os.Getenv("S3_ACCESS_KEY"),
		S3SecretKey:       os.Getenv("S3_SECRET_KEY"),
		S3UseSSL:          getbool("S3_USE_SSL", true),
		StorageDriver:     getenv("STORAGE_DRIVER", "fs"),
		StorageDir:        getenv("STORAGE_DIR", "./data/attachments"),
		ClamAVAddr:        clamAVAddr(getenv("APP_ENV", "development"), os.Getenv("CLAMAV_ADDR")),
		AllowSelfRegister: getbool("ALLOW_SELF_REGISTER", false),
		MetricsToken:      os.Getenv("METRICS_TOKEN"),
		SetupToken:        os.Getenv("SETUP_TOKEN"),
		SeedExampleData:   getbool("SEED_EXAMPLE_DATA", false),
		WebDir:            os.Getenv("WEB_DIR"),
		FFmpegBin:         os.Getenv("FFMPEG_BIN"),
		FFprobeBin:        os.Getenv("FFPROBE_BIN"),
		WhisperBin:        os.Getenv("WHISPER_BIN"),
		WhisperModel:      os.Getenv("WHISPER_MODEL"),
		WhisperLang:       os.Getenv("WHISPER_LANG"),
	}
	cfg.WhisperThreads, _ = strconv.Atoi(os.Getenv("WHISPER_THREADS"))
	cfg.WhisperMaxSeconds, _ = strconv.Atoi(os.Getenv("WHISPER_MAX_SECONDS"))
	cfg.WhisperMinFreeMB, _ = strconv.Atoi(os.Getenv("WHISPER_MIN_FREE_MB"))
	cfg.TranscriptTTLHours = 24
	if v, err := strconv.Atoi(os.Getenv("TRANSCRIPT_TTL_HOURS")); err == nil && v != 0 {
		cfg.TranscriptTTLHours = v
	}
	cfg.MaxAttachment = 25 << 20
	if v := os.Getenv("MAX_ATTACHMENT_MB"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			return cfg, errors.New("MAX_ATTACHMENT_MB deve estar entre 1 e 100")
		}
		cfg.MaxAttachment = int64(n) << 20
	}
	for name, dst := range map[string]*int{"DB_MAX_CONNS": &cfg.DBMaxConns, "DB_MIN_CONNS": &cfg.DBMinConns} {
		if v := os.Getenv(name); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 || n > 200 {
				return cfg, errors.New(name + " deve ser um número de conexões entre 1 e 200")
			}
			*dst = n
		}
	}
	cfg.HistoryMediaBudget = 2048 << 20 // 2 GB
	if v := os.Getenv("HISTORY_MEDIA_MAX_MB"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 1<<20 {
			return cfg, errors.New("HISTORY_MEDIA_MAX_MB deve ser um número de MB (0 desliga o download de PDFs do histórico)")
		}
		cfg.HistoryMediaBudget = int64(n) << 20
	}
	if cfg.StorageDriver != "fs" && cfg.StorageDriver != "s3" {
		return cfg, errors.New("STORAGE_DRIVER deve ser fs ou s3")
	}

	var errs []error

	ttl, err := time.ParseDuration(getenv("SESSION_TTL", "720h"))
	if err != nil {
		errs = append(errs, fmt.Errorf("SESSION_TTL inválido: %w", err))
	}
	cfg.SessionTTL = ttl

	idle, err := time.ParseDuration(getenv("SESSION_IDLE_TIMEOUT", "720h"))
	if err != nil {
		errs = append(errs, fmt.Errorf("SESSION_IDLE_TIMEOUT inválido: %w", err))
	}
	cfg.SessionIdle = idle

	// Teto da renovação: a sessão se renova enquanto a pessoa usa o app, mas nunca passa deste prazo desde o login.
	maxLife, err := time.ParseDuration(getenv("SESSION_MAX_LIFETIME", "2160h"))
	if err != nil {
		errs = append(errs, fmt.Errorf("SESSION_MAX_LIFETIME inválido: %w", err))
	}
	cfg.SessionMaxLifetime = maxLife

	if err := cfg.LogLevel.UnmarshalText([]byte(getenv("LOG_LEVEL", "info"))); err != nil {
		errs = append(errs, fmt.Errorf("LOG_LEVEL inválido: %w", err))
	}

	if cfg.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL é obrigatório"))
	}

	if cfg.WhatsAppProvider != "whatsmeow" && cfg.WhatsAppProvider != "fake" {
		errs = append(errs, errors.New("WHATSAPP_PROVIDER deve ser whatsmeow ou fake"))
	}
	if cfg.EncryptionKey == "" {
		errs = append(errs, errors.New("ENCRYPTION_KEY é obrigatório (gere com: openssl rand -base64 32)"))
	}

	if !cfg.IsDevelopment() {
		if !cfg.CookieSecure {
			errs = append(errs, errors.New("COOKIE_SECURE deve ser true fora de development"))
		}
		if cfg.WhatsAppProvider == "fake" {
			errs = append(errs, errors.New("WHATSAPP_PROVIDER=fake só é permitido em development"))
		}
		if !cfg.RequireAdminMFA {
			errs = append(errs, errors.New("REQUIRE_ADMIN_MFA deve ser true fora de development"))
		}
	}

	return cfg, errors.Join(errs...)
}

func getenv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

func getbool(key string, fallback bool) bool {
	v, ok := os.LookupEnv(key)
	if !ok || v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}

func splitList(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// clamAVAddr resolve o endereço do antivírus. Definido, vale o definido ("off" desliga). Vazio em produção
// usa o clamd do próprio compose (serviço "clamav"); em desenvolvimento e testes fica desligado.
func clamAVAddr(env, v string) string {
	switch v {
	case "off":
		return ""
	case "":
		if env == "production" {
			return "clamav:3310"
		}
	}
	return v
}
