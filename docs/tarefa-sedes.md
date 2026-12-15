Implementar "SEDES" no Escritório Virtual (escritoriovirtual.teteatete.com.br). Repositório: C:\Users\Riquelme\hub\escritorio-sedes, branch feat/sedes (checkpoint git tag checkpoint/antes-sedes). Leia AGENTS.md e as migrações em supabase/migrations antes de começar.

DECISÕES DO DONO (Riquelme)
1. Sede = o escritório que já existe (tabela public.offices). Cada empresa tem o seu escritório, com mapa e salas.
2. Assinatura por sede. O admin da plataforma ("Gestor Max" = profiles.role = 'admin') define o LIMITE de pessoas de cada sede (quantos membros podem estar no escritório; é diferente de max_online, que é quantos ao mesmo tempo — mantenha os dois).
3. Gestor da sede = o dono da equipe. O admin dá o cargo de gestor para ele (use office_role 'owner' ou 'moderator' conforme o que já existe; se precisar de um cargo novo, explique). O gestor da sede adiciona e remove usuários do escritório dele (convite por e-mail/link, como já existe em src/lib/invite.ts), até o limite. O gestor NÃO vê outras sedes nem as chaves.
4. Cada sede roda NA CONTA DO CLIENTE: as chaves de TODOS os serviços externos ficam por sede — áudio/vídeo (Cloudflare Realtime: app id/secret e TURN; e LiveKit: url/api key/secret, porque o código suporta os dois — veja mediaProvider em src/lib/env.ts) e chat/presença (Ably: API key). Hoje essas chaves são globais (variáveis de ambiente).
5. SÓ o admin (Gestor Max) cadastra e troca as chaves, no admin do escritório (src/app/admin/escritorios/[id]).
6. Sede SEM as chaves necessárias NÃO FUNCIONA: ao entrar, a pessoa vê uma mensagem clara ("Este escritório ainda não foi ativado. Fale com o administrador.") e nenhuma chamada usa as chaves globais da Téte à Téte. As chaves globais deixam de ser usadas para escritórios (podem continuar só para testes locais se você deixar isso explícito e desligado em produção).
7. Uso por sede: o consumo de cada sede (minutos/GB de mídia, mensagens/conexões do Ably) aparece separado — na tela do admin para cada sede e numa visão para o gestor da sede (só a dele). A tela atual "Uso e custos" (src/lib/plan.ts, src/app/admin/uso) passa a ser por sede.

SEGURANÇA
- Chaves guardadas cifradas no banco (AES-256-GCM com um segredo do servidor novo, ex. OFFICE_KEYS_ENCRYPTION_KEY, secret do Worker), nunca enviadas ao navegador (mostre só os 4 últimos caracteres), nunca em log. Tabela própria (ex. office_credentials) com RLS que só o service role lê; nada acessível pelo client do Supabase.
- Ao salvar, testar a chave no provedor (chamada barata de leitura) e mostrar se funcionou.
- Os tokens que o navegador recebe (LiveKit token, Ably token request, Cloudflare Realtime sessão/TURN) passam a ser gerados no servidor com as chaves DA SEDE da pessoa, conferindo que ela é membro da sede.
- O limite de pessoas é conferido no servidor (convite aceito, adição manual) e também na RLS/função do banco se for o padrão do projeto.

BANCO
- Migração nova em supabase/migrations (aditiva; colunas novas com default que não quebre o que existe) + um SQL de reversão em docs/. NÃO aplique em produção (o projeto usa o Supabase de produção; não há banco local). Não rode nada contra o Supabase.

TESTES
- vitest para: cifrar/decifrar chave; escolha de chave por sede (sede sem chave → erro "não ativado", nunca cai na chave global); limite de pessoas (bloqueia acima do limite); gestor não consegue ler chaves nem gerir outra sede; geração de token usa a chave da sede.
- npm run check (typecheck + lint + test) e npm run build passando.

ENTREGA
- docs/sedes.md: o que mudou, telas novas (admin e gestor), como cadastrar as chaves de uma sede (passo a passo em cada provedor: onde criar a app/conta e quais campos copiar), o SQL da migração para eu aplicar com aprovação, e a LISTA DO QUE QUEBRA NO DIA DA PUBLICAÇÃO: todos os escritórios existentes ficam sem chave → param de funcionar até o admin cadastrar. Proponha como evitar o apagão (ex.: publicar com uma chave "ativação pendente" por X dias, ou rodar um script que cadastra as chaves atuais da Téte à Téte só no escritório da própria Téte à Téte), sem decidir sozinho.
- Commits por etapa, tag checkpoint/sedes. Sem push, sem deploy, sem migração em produção.
Termine com um resumo curto e a linha FIM-SEDES.
