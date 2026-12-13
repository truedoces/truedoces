# TrueDoces

Vitrine e painel administrativo da confeitaria True Doces. A branch `main` guarda o código e as migrações. O Supabase da TrueDoces armazena o catálogo, o conteúdo institucional, as fotos e as contas administrativas.

## Desenvolvimento

Use Node.js 24. Rode `npm ci` e `npm run dev`. A vitrine fica em `/` e o painel em `/admin.html`. `npm run build` gera as duas páginas em `dist` e `npm run preview` serve essa compilação. Adicione `?demo=1` ao endereço para usar o catálogo de exemplo e gravar as alterações de demonstração neste navegador.

O build usa a URL e a chave publicável do Supabase da TrueDoces, registradas em `assets/config.js` para funcionar também no preview do Lovable. Para usar outro ambiente autorizado, copie `.env.example` para `.env.local` e preencha os valores públicos desse ambiente. Senhas e chaves de servidor ficam fora do repositório. Consulte [a configuração do Supabase](supabase/README.md) para ativar banco, fotos e acesso ao painel.

## Sincronização e publicação

O GitHub Actions valida a compilação a cada alteração na `main` e nos pull requests direcionados a ela. A conexão com o projeto do Lovable está pendente. O [Git Sync do Lovable](https://docs.lovable.dev/integrations/github) cria um repositório na primeira vinculação. Confirme o commit ativo nos dois serviços quando houver um vínculo. A sincronização do código e a publicação do site são operações separadas.
