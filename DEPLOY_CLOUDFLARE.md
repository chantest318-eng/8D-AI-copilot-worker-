# Cloudflare Pages Deployment

## Recommended deployment mode

This project is a Vite static site. The simplest deployment method is:

- host on Cloudflare Pages
- connect the GitHub repository
- let Cloudflare build on each push

## Required build settings

- Framework preset: `Vite`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/`
- Node.js version: `22`

## Environment variables

If you need real AI API access in production, configure the same variables shown in [`.env.example`](./.env.example) inside the Cloudflare Pages project settings.

Common examples:

- `VITE_USE_REMOTE_API=true`
- `VITE_API_BASE_URL=https://your-api-domain.example.com`
- `VITE_AI_PROVIDER=gemini`

Do not upload `.env.local` to GitHub.

## SPA routing

This project includes [`public/_redirects`](./public/_redirects):

```txt
/* /index.html 200
```

That tells Cloudflare Pages to serve `index.html` for client-side routes.

## Push to GitHub

Run these commands in PowerShell from the project root:

```powershell
git init
git branch -M main
git add .
git commit -m "Prepare app for Cloudflare Pages deployment"
git remote add origin https://github.com/<your-name>/<your-repo>.git
git push -u origin main
```

If the remote already exists, use:

```powershell
git remote set-url origin https://github.com/<your-name>/<your-repo>.git
git push -u origin main
```

## Connect GitHub to Cloudflare Pages

1. Open Cloudflare Dashboard.
2. Go to `Workers & Pages`.
3. Click `Create`.
4. Choose `Pages`.
5. Choose `Connect to Git`.
6. Authorize GitHub if prompted.
7. Select this repository.
8. Use these build settings:
   - Framework preset: `Vite`
   - Build command: `npm run build`
   - Build output directory: `dist`
9. Add any required environment variables.
10. Click `Save and Deploy`.

## Subsequent updates

After the first deployment, future updates are:

```powershell
git add .
git commit -m "Describe your change"
git push
```

Cloudflare Pages will rebuild automatically from GitHub.
