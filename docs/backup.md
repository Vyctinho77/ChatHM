# Backup e restauração

Status: **em redefinição** (09/12/2026). Nada de backup está ligado na produção.

## O que aconteceu
Foi feito um backup por container na VPS (dump cifrado com age + cópia dos anexos para um S3, com `restore-test.sh`). Foi testado com banco e destino locais
e **removido** (commits `8593d8c` a `5df0c4d` no histórico) porque todo destino externo testado cobra: Cloudflare R2 exige cartão, Bunny Storage tem mínimo de
US$ 1/mês. A decisão é não pagar; o backup passa a usar o próprio Supabase.

## Fatos que valem para qualquer solução
- O plano do Supabase é **free**: **não há backup automático** do projeto (isso é do plano Pro). O banco `ChatHM` tem ~90 MB (PostgreSQL 17, região `sa-east-1`).
- Os **anexos** ficam no volume Docker `attachments` da VPS, não no Supabase. Qualquer plano que só copie o banco deixa os anexos sem cópia.
- `ENCRYPTION_KEY` fica fora do sistema; sem ela, a sessão do WhatsApp e os autenticadores restaurados não abrem.
- Um backup no **mesmo projeto** do banco não protege de perder o projeto; precisa ser em outro projeto.

## Plano em discussão (Supabase, grátis)
Segundo projeto gratuito (`chathm-backup`) que **puxa** os dados do projeto `ChatHM` por `postgres_fdw`, agendado com `pg_cron`, guardando poucos dias em schemas
datados (o limite do plano grátis é 500 MB por projeto), com rotina de verificação da restauração. Pendente: aprovação e criação do projeto.
