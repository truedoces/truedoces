# True Doces no Supabase

1. Use o projeto Supabase dedicado à TrueDoces. Inspecione as tabelas e o histórico e aplique as migrações de `supabase/migrations` em ordem pela CLI ou pelo conector Supabase, registrando-as no histórico do projeto.
2. Crie ou confirme a conta administrativa escolhida em Authentication → Users. Com permissões de proprietário, associe o UUID existente a `truedoces_private.admins`. Por exemplo, use `insert into truedoces_private.admins (user_id) values ('UUID-REAL-AQUI'::uuid) on conflict do nothing;`.
3. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no ambiente de compilação. Use a chave pública `sb_publishable_`. Pelo painel, atualize o conteúdo do site e informe o WhatsApp comercial com DDI e DDD quando o número estiver confirmado.
4. Valide o login do administrador em `/admin.html`, cadastre um item com foto, publique e confira a vitrine em uma sessão anônima. O recurso de ocultar permite retirar produtos da vitrine.
5. O estoque descreve unidades de venda disponíveis e limita a quantidade selecionada pelo visitante. A confirmação do pedido ocorre pelo contato com a True Doces e o estoque é ajustado no painel. O campo sob encomenda permite consultas sem estoque imediato.

`truedoces_products` guarda o catálogo e `truedoces_site_content` guarda os textos, canais de contato e referências das imagens da vitrine. Os arquivos ficam nos buckets `truedoces-product-photos` e `truedoces-site-photos`. As políticas permitem leitura pública dos produtos publicados e do conteúdo da vitrine. A gravação exige autenticação e autorização administrativa. Os arquivos enviados a esses buckets têm URLs públicas. Envie apenas fotos destinadas à vitrine.
