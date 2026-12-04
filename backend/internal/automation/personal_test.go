package automation

import "testing"

func TestPersonalDataWall(t *testing.T) {
	for _, s := range []string{"CPF 123.456.789-01", "cpf: 52998224725", "meu cpf é 529 982 247 25", "documento 52998224725", "RG 1234567-8", "CNH: 12345678900", "Nascimento: 12/03/1985", "nascida em 01-02-1990"} {
		if !PersonalData(s) {
			t.Errorf("%q deveria ser dado pessoal", s)
		}
	}
	for _, s := range []string{"CNPJ 12.345.678/0001-95", "ligue 92988001111", "(92) 98800-1111", "e-mail a@b.com", "valor R$ 1.234,56 vence 05/11", "protocolo 12345678901", "CEP 69000-123"} {
		if PersonalData(s) {
			t.Errorf("%q não é dado pessoal sensível", s)
		}
	}
}
