# StockBite V2 — Pantry, Fridge & Kitchen Manager

Inspired by **KitchenPal**, StockBite V2 is a real-world inventory, expiry tracking, waste logging, meal planning, and auto-reorder app for homes, cafes, and quick-service kitchens.

## Setup
1. **Supabase:** Run `database/schema.sql` in the SQL Editor.
2. **Backend:**
   ```bash
   cd backend
   python -m venv venv && source venv/bin/activate  # Windows: venv\Scripts\activate
   pip install -r requirements.txt
   cp .env.example .env  # add Supabase URL & service_role key
   uvicorn main:app --reload --port 8000
   ```
3. **Frontend:**
   ```bash
   cd frontend
   npm install
   cp .env.local.example .env.local  # add Supabase URL & anon key
   npm run dev
   ```

## Cloudflare deployment

The Next.js frontend is configured for Cloudflare Workers using the OpenNext adapter.
The FastAPI backend can be deployed separately to Railway using the included Docker
configuration.

1. Connect the project repository to Railway and deploy the service using
   `railway.json` at the repository root.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Railway's service variables.
   Set `FRONTEND_URL` to your deployed Cloudflare frontend origin. Keep the service-role
   key in Railway only; never expose it in the frontend.
3. After Railway assigns the backend a public domain, set `NEXT_PUBLIC_API_URL` to that
   URL in the Cloudflare Worker build variables. This value is embedded at build time.
4. From `frontend`, authenticate with Cloudflare and deploy:
   ```bash
   npx wrangler login
   npm run cf:preview
   npm run cf:deploy
   ```

For a local deploy from PowerShell, provide the backend URL before building:
```powershell
$env:NEXT_PUBLIC_API_URL = "https://your-backend.example.com"
npm run cf:deploy
```
