# Cloudflare'ga joylash — bosqichma-bosqich (terminalsiz)

## 1. GitHub
1. github.com/new → nomi `restoran-pos`, **Private**, hech narsa belgilamang → Create repository.
2. Zipni kompyuteringizda oching. Repo sahifasida **uploading an existing file** havolasini bosing.
3. Zip ichidagi **barcha fayl va papkalarni** (restoran-pos papkasining ichidagilarni, papkaning o'zini emas) sudrab tashlang → Commit changes.
   Tekshiring: repo bosh sahifasida `package.json`, `wrangler.jsonc`, `worker/`, `src/`, `migrations/` ko'rinishi kerak.

## 2. D1 baza
1. dash.cloudflare.com → **Storage & Databases → D1 SQL Database → Create** → nomi aynan `restoran-pos`.
2. **Database ID** ni nusxalang.
3. GitHub'da `wrangler.jsonc` faylini oching → qalam (Edit) → `"database_id": "00000000-0000-0000-0000-000000000000"` dagi nollar o'rniga o'z ID'ingizni qo'ying → Commit changes.

## 3. Worker'ni repo'ga ulash
1. Cloudflare → **Workers & Pages → Create → Import a repository** → GitHub'ni ulang → `restoran-pos` ni tanlang.
2. Sozlamalar:
   - Project name: `restoran-pos` (wrangler.jsonc dagi nom bilan bir xil bo'lishi shart)
   - Build command: `npm run build`
   - Deploy command: `npm run deploy:ci`
3. **Deploy** → 2-4 daqiqa kuting. Build log oxirida `Deployed restoran-pos` va manzil chiqadi.

Agar log'da `d1 migrations apply` bosqichida ruxsat xatosi (Authentication / permission) chiqsa:
D1 → restoran-pos → **Console** ga `migrations/0001_init.sql`, `0002_v4.sql`, keyin `0003_sync.sql` ichidagini to'liq joylab Execute qiling,
so'ng Worker → Settings → Build → Deploy command'ni `npx wrangler deploy` ga o'zgartirib, qayta deploy qiling.

## 4. Maxfiy kalit
Worker → **Settings → Variables and Secrets → Add** → Type: **Secret**, Name: `JWT_SECRET`,
Value: kamida 40 belgili tasodifiy satr (masalan parol generatoridan) → Deploy.

## 5. Tekshirish
1. `https://restoran-pos.<subdomen>.workers.dev/api/health` → `{"status":"ok"...}`
2. Bosh sahifa → birinchi admin hisobini yarating.
3. Boshqaruv → Zallar va stollar, Menyu, Xodimlar, Sozlamalar.

## 6. Telegram (ixtiyoriy)
Xuddi 4-qadamdek ikkita Secret: `TELEGRAM_BOT_TOKEN` (@BotFather), `TELEGRAM_CHAT_ID` (guruh ID).
Boshqaruv → Sozlamalar → Sinov xabari.

Bundan keyin GitHub'ga har bir o'zgarish yuklanganda sayt avtomatik yangilanadi.

## v3 dan v4 ga yangilash
1. GitHub'dagi repo'ga v4 zip ichidagi fayllarni yuklang (ustidan yozing) → Commit.
2. Cloudflare avtomatik qayta joylaydi; `deploy:ci` buyrug'i `0002_v4.sql` ni o'zi qo'llaydi.
   Ruxsat xatosi bo'lsa: D1 → Console ga faqat `migrations/0002_v4.sql` ni joylab Execute qiling.
3. Boshqaruv → Sozlamalar: to'lov usullari (UzQR!), bonus foizi, QR-menyu.
4. Boshqaruv → Ombor: ingredientlar; Menyu: modifikatorlar, texnologik karta va MXIK kodlari.

## v4 dan v5 ga yangilash (Wi‑Fi rejimi)
1. GitHub'dagi repo'ga v5 zip ichidagi fayllarni yuklang (ustidan yozing) → Commit.
   Cloudflare avtomatik qayta joylaydi; `deploy:ci` `0003_sync.sql` ni o'zi qo'llaydi.
   Ruxsat xatosi bo'lsa: D1 → Console ga faqat `migrations/0003_sync.sql` ni joylab Execute qiling.
2. Lokal server ishlatmoqchi bo'lsangiz: Worker → Settings → Variables and Secrets → Secret `SYNC_KEY`
   (kamida 32 belgi) → Deploy. Keyin restorandagi kompyuterda **LOKAL-SERVER.md** bo'yicha.
   Lokal server ishlatmasangiz hech narsa qilish shart emas — bulut avvalgidek ishlaydi.
