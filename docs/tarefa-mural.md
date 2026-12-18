TAREFA: MURAL no Escritório Virtual (pedido da gestora da agência).

Repositório: C:\Users\Riquelme\hub\escritorio-sedes, branch feat/academy-connect (= origin/main, d465e51). Crie a branch feat/mural a partir dela. Leia AGENTS.md/README, docs/sedes.md, docs/convidados.md, docs/ably-v3.md e o código do mapa (src/components/office/**, em especial ItemDialog.tsx, GameDialog e como objetos do mapa abrem diálogos por proximidade/clique), as rotas src/app/api/**, o realtime Ably (canais por sede) e supabase/migrations (padrão: SQL aditivo, RLS, service role, arquivo de reversão em docs/).

PRINCÍPIO: usabilidade acima de tudo. Quem usa é equipe de agência, não técnica. Tudo óbvio, rótulos claros, poucos cliques, mensagens amigáveis; funciona bem no celular (390px).

DECISÕES DO CLIENTE
1. Onde: um QUADRO/MURAL na parede do mapa (objeto visível, com o ícone de mural). O avatar chega perto (aparece a dica "Abrir mural", como nos outros objetos) ou a pessoa clica nele → abre o mural (diálogo grande com os cards em grade).
   - Cada sede tem seu mural (um por sede). Posicione o quadro num lugar de parede livre no mapa padrão; se o mapa tem editor de itens, ele deve poder ser movido como os outros objetos.
2. Quem: QUALQUER membro da equipe da sede adiciona, edita e apaga qualquer card. Convidado (link de convidado) só VÊ, não edita.
3. O card pode ter: título, texto, cor (paleta de ~6 cores tipo post-it), imagem opcional (upload, usando o armazenamento que o projeto já usa para mídia; limite de tamanho; redimensionar se der), link opcional (abre em nova aba, mostrado como botão "Abrir link"), e data de validade opcional (depois dela o card some sozinho do mural; quem edita pode ver os vencidos num filtro "Vencidos" e reativar/apagar). Mostrar autor e data em cada card ("por Fulana · há 2 h"; "editado").
   - Fixar no topo (pin) é bem-vindo se for simples.
   - Apagar pede confirmação.
4. Aviso: quando alguém posta um card NOVO, quem está online recebe um aviso discreto (toast "Fulana postou no mural: <título>" com botão "Ver") via o realtime que o projeto já usa; e o quadro no mapa ganha uma bolinha de "novidade" até a pessoa abrir o mural (controle por usuário: último visto).
   - Atualização em tempo real: se o mural está aberto e alguém adiciona/edita/apaga, a lista atualiza sozinha.

BANCO
- Migração aditiva nova em supabase/migrations (próximo número, ex. 20261218000019_office_board.sql): tabela de cards (sede, autor, título, texto, cor, image_url/path, link_url, expires_at, pinned, created_at, updated_at, updated_by) + tabela/coluna de "último visto" por usuário/sede. RLS no padrão do repo. Reversão em docs/reverter-mural.sql.
- Validação no servidor (tamanhos, URL http/https apenas, cor da paleta, pertence à sede, convidado não escreve).

VERIFICAR
- npm run lint / tsc, testes (vitest) com casos novos (permissões: membro cria/edita/apaga de outro; convidado bloqueado; outra sede bloqueada; vencido some; URL inválida rejeitada), npm run build.
- Teste no navegador com dev local (veja como o projeto roda localmente/mocks); capturas em docs/capturas-mural/: quadro no mapa com bolinha, mural aberto com vários cards (cores, imagem, link, validade), criar/editar card, toast de aviso, celular 390px.
- NÃO aplicar migração em produção, NÃO publicar, sem push. Commits por etapa.
- Entregue docs/mural.md (o que é, como usar em linguagem simples, SQL e reversão, riscos). Termine com resumo curto e FIM-MURAL.
