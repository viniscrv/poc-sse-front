# MultiUpload - Projeto React Simples com SSE

Projeto React extremamente simples para upload múltiplo de arquivos com suporte a Server-Sent Events (SSE) para mostrar progresso em tempo real.

## Instalação

```bash
npm install
```

## Executar

```bash
npm run dev
```

O projeto estará disponível em `http://localhost:5173`

## Configuração da API

O projeto está configurado para enviar arquivos para `http://localhost:3000/documents/bulk-upload` usando SSE.

As configurações fixas (headers, folderId) estão definidas no arquivo `src/App.jsx` na constante `API_CONFIG`:

- **Endpoint**: `http://localhost:3000/documents/bulk-upload`
- **Headers fixos**:
  - `x-organization-id`
  - `x-area-id`
  - `Authorization` (Bearer token)
- **Parâmetro fixo**: `folderId`

Para alterar essas configurações, edite o objeto `API_CONFIG` no arquivo `src/App.jsx`.

## Estrutura da Requisição

A API recebe os arquivos no campo `files` usando `multipart/form-data`. Todos os arquivos são enviados em uma única requisição POST, e a resposta é um stream SSE que envia eventos de progresso em tempo real.

## Funcionalidades

- ✅ Upload múltiplo de arquivos
- ✅ Suporte a Server-Sent Events (SSE)
- ✅ Exibição de progresso em tempo real
- ✅ Lista de eventos de progresso
- ✅ Headers e parâmetros fixos configurados

