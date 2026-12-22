// Package secretbox cifra segredos em repouso com AES-256-GCM.
//
// Formatos (o primeiro byte diz qual):
//
//	v1: 0x01 || nonce (12) || ciphertext+tag            (chave única, id 1; o formato de sempre)
//	v2: 0x02 || id da chave (1) || nonce (12) || ciphertext+tag
//
// O AAD (dados associados) amarra o ciphertext ao seu contexto (ex.: "mfa:<user_id>"),
// impedindo que um valor seja copiado para outra linha e aceito.
//
// Chaveiro: várias chaves, cada uma com um id (1 a 255). A primeira cifra; todas decifram. Assim dá para trocar a chave
// sem parar o sistema: entra a nova na frente, a antiga continua só para ler, e um recifrar em lote aposenta a antiga.
// Com uma chave só e id 1 o formato gravado continua o v1, idêntico ao de antes (uma versão anterior do app ainda lê).
package secretbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const (
	version1 byte = 1
	version2 byte = 2
)

var ErrDecrypt = errors.New("secretbox: falha ao decifrar")

type Box struct {
	keys    map[byte]cipher.AEAD
	current byte // id da chave que cifra
}

func newAEAD(keyB64 string) (cipher.AEAD, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(keyB64))
	if err != nil {
		return nil, fmt.Errorf("a chave não é base64 válido: %w", err)
	}
	if len(key) != 32 {
		return nil, fmt.Errorf("a chave deve ter 32 bytes (tem %d)", len(key))
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// New cria um Box a partir de uma chave de 32 bytes codificada em base64 (id 1, formato v1).
func New(keyB64 string) (*Box, error) {
	aead, err := newAEAD(keyB64)
	if err != nil {
		return nil, fmt.Errorf("ENCRYPTION_KEY: %w", err)
	}
	return &Box{keys: map[byte]cipher.AEAD{1: aead}, current: 1}, nil
}

// NewRing cria um Box com várias chaves: "id:base64,id:base64". A primeira cifra; todas decifram.
// Os dados antigos (formato v1) são lidos com a chave de id 1, que deve ser a ENCRYPTION_KEY original.
func NewRing(spec string) (*Box, error) {
	b := &Box{keys: map[byte]cipher.AEAD{}}
	for i, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		idStr, keyB64, ok := strings.Cut(part, ":")
		id, err := strconv.Atoi(strings.TrimSpace(idStr))
		if !ok || err != nil || id < 1 || id > 255 {
			return nil, errors.New("ENCRYPTION_KEYS: cada item deve ser id:chave, com id de 1 a 255")
		}
		if _, dup := b.keys[byte(id)]; dup {
			return nil, fmt.Errorf("ENCRYPTION_KEYS: id %d repetido", id)
		}
		aead, err := newAEAD(keyB64)
		if err != nil {
			return nil, fmt.Errorf("ENCRYPTION_KEYS (id %d): %w", id, err)
		}
		b.keys[byte(id)] = aead
		if i == 0 || b.current == 0 {
			b.current = byte(id)
		}
	}
	if len(b.keys) == 0 {
		return nil, errors.New("ENCRYPTION_KEYS vazio")
	}
	return b, nil
}

// CurrentID é o id da chave que cifra hoje.
func (b *Box) CurrentID() byte { return b.current }

// NeedsRekey diz se o valor foi cifrado com outra chave que não a atual (ou no formato antigo, com a atual diferente de 1).
func (b *Box) NeedsRekey(data []byte) bool {
	if len(data) < 2 {
		return false
	}
	switch data[0] {
	case version1:
		return b.current != 1
	case version2:
		return data[1] != b.current
	}
	return false
}

func (b *Box) Seal(plaintext, aad []byte) ([]byte, error) {
	aead := b.keys[b.current]
	nonce := make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	out := make([]byte, 0, 2+len(nonce)+len(plaintext)+aead.Overhead())
	if b.current == 1 {
		out = append(out, version1)
	} else {
		out = append(out, version2, b.current)
	}
	out = append(out, nonce...)
	return aead.Seal(out, nonce, plaintext, aad), nil
}

func (b *Box) Open(data, aad []byte) ([]byte, error) {
	if len(data) < 1 {
		return nil, ErrDecrypt
	}
	var id byte
	var rest []byte
	switch data[0] {
	case version1:
		id, rest = 1, data[1:]
	case version2:
		if len(data) < 2 {
			return nil, ErrDecrypt
		}
		id, rest = data[1], data[2:]
	default:
		return nil, ErrDecrypt
	}
	aead, ok := b.keys[id]
	if !ok {
		return nil, ErrDecrypt
	}
	ns := aead.NonceSize()
	if len(rest) < ns+aead.Overhead() {
		return nil, ErrDecrypt
	}
	pt, err := aead.Open(nil, rest[:ns], rest[ns:], aad)
	if err != nil {
		return nil, ErrDecrypt
	}
	return pt, nil
}

// textPrefix marca um texto cifrado guardado numa coluna de texto. O que não tem a marca é texto antigo, ainda sem cifra.
const textPrefix = "chathm-enc1:"

// IsSealedText diz se o valor é um texto já cifrado por SealText.
func IsSealedText(s string) bool { return strings.HasPrefix(s, textPrefix) }

// SealText cifra um texto para uma coluna de texto: "chathm-enc1:" + base64. Texto vazio continua vazio (mensagem apagada, sem legenda).
func (b *Box) SealText(s string, aad []byte) (string, error) {
	if s == "" {
		return "", nil
	}
	ct, err := b.Seal([]byte(s), aad)
	if err != nil {
		return "", err
	}
	return textPrefix + base64.RawStdEncoding.EncodeToString(ct), nil
}

// OpenText devolve o texto claro. Valores sem a marca "chathm-enc1:" são texto antigo e voltam como estão (migração gradual).
func (b *Box) OpenText(s string, aad []byte) (string, error) {
	if !IsSealedText(s) {
		return s, nil
	}
	ct, err := base64.RawStdEncoding.DecodeString(s[len(textPrefix):])
	if err != nil {
		return "", ErrDecrypt
	}
	pt, err := b.Open(ct, aad)
	if err != nil {
		return "", err
	}
	return string(pt), nil
}
