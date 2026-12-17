# Restoran POS (Cloudflare Workers + D1)

Restoranlar uchun kassa tizimi: zal xaritasi, ofitsiant cheklari, oshxona/bar ekrani (KDS),
to'lov va 80 mm chek, smena (X/Z hisobot), hisobotlar, menyu va zaxira, xodimlar va rollar,
Telegram xabarnomalar, audit jurnali.

`POS_System_Complete_Guide` qo'llanmasi asosida yozilgan. Qo'llanma do'kon (retail) uchun
Django + PostgreSQL stekida; bu loyiha uning qoidalarini saqlab, **restoranga** va
**Cloudflare**ga moslashtirilgan. Farqlar pastda, "Qo'llanmadan farqlar" bo'limida.

## v5 da yangi: internetsiz Wi‑Fi rejimi

Internet yo'q, lekin ofitsiantlarda smartfon bor bo'lsa: POS restoranning o'zidagi kompyuterda
(**lokal server**) ishlaydi, telefonlar shu kompyuterga bir xil Wi‑Fi orqali ulanadi.
To'liq yo'riqnoma: **[LOKAL-SERVER.md](LOKAL-SERVER.md)**.

| Funksiya | Qanday |
|---|---|
| **Lokal server** | `start-local.bat` (Windows) yoki `./start-local.sh`. Bulutdagi bilan **aynan bir xil** API kodi Node.js da, baza SQLite fayl (`data/pos.db`) |
| **Telefonlarni ulash** | Boshqaruv → Telefonlarni ulash: LAN manzil va QR kod. HTTP da ishlashi uchun UUID va nusxalash zaxira yo'llari qo'shildi; telefon ekraniga moslashtirildi, "Savat" tugmasi |
| **Real vaqt** | WebSocket: ofitsiant yuborgan taom oshxona ekraniga ~0,3 soniyada chiqadi; zal, chek, cheklar ro'yxati, smena o'zi yangilanadi |
| **Bulut sinxronizatsiyasi** | Har bir o'zgarish navbatga yoziladi va internet bo'lganda Cloudflare D1 ga yuboriladi (22 jadval). Bulut "ko'zgu" rejimida: hisobotlarni istalgan joydan ko'rish |
| **Internetsiz to'lov** | UzQR/Click/Payme/Uzum internetsiz o'chiriladi, naqd va karta terminali ishlaydi |
| **Fiskal navbat** | Internetsiz yopilgan cheklar "fiskallanmagan" ro'yxatida to'planadi; internet qaytganda ogohlantirish |
| **Telegram** | Lokal serverdan yuboriladi, internetsiz paytda navbatda turadi |

Sinovlar: `scripts/smoke.mjs` (30) va `scripts/smoke-v4.mjs` (39) lokal serverda ham, bulutda ham o'tadi;
`scripts/sync-compare.mjs` lokal baza va bulutni jadvalma-jadval solishtiradi.

## v4 da yangi (bozordagi tizimlar tahlilidan keyin)

Toast, Square, Lightspeed, iiko, r_keeper, Poster, Jowi va AliPos bilan solishtirib, eng muhim
yetishmayotgan qismlar qo'shildi:

| Funksiya | Qayerda | Kim uchun |
|---|---|---|
| **Aralash to'lov** va O'zbekiston usullari: naqd, Uzcard/Humo, Visa/MC, **UzQR**, Click, Payme, Uzum, bonus | Chek → To'lash | Kassir |
| **Modifikatorlar**: garnir (majburiy), qo'shimcha (+narx), achchiqligi; oshxona ekranida ko'rinadi | Boshqaruv → Menyu → Modifikatorlar | Menejer, ofitsiant, oshpaz |
| **Ombor va texnologik karta**: ingredientlar, kirim (o'rtacha tannarx), isrof, inventarizatsiya; sotuvda avtomatik hisobdan chiqarish | Boshqaruv → Ombor; taom kartasida "Texnologik karta" | Menejer |
| **Food cost** hisoboti: taom tannarxi %, marja | Boshqaruv → Hisobotlar | Egasi |
| **Mijozlar bazasi va bonus**: telefon bo'yicha, bonus yig'ish/sarflash, doimiy chegirma, tarix | Mijozlar; Chek → Mijoz / bonus | Hamma |
| **Stol bron qilish**: vaqt kesishuvini tekshiradi, zalda ko'rinadi, "Keldi → chek" | Bron | Ofitsiant, kassir |
| **Chekni bo'lish**: tanlangan taomlar yangi chekka o'tadi | Chek → Chekni bo'lish | Ofitsiant |
| **Fiskal tayyorgarlik**: MXIK (IKPU) va o'lchov kodi, fiskal chek ma'lumoti (JSON), fiskal belgi, "fiskal berilmagan cheklar" hisoboti | Menyu, Chek, Hisobotlar | Kassir, egasi |
| **QR-menyu** (kirishsiz): `https://<sayt>/m` | Sozlamalar | Mehmonlar |

Yangilash: `npm run db:migrate:remote` (yoki deploy:ci) `migrations/0002_v4.sql` ni qo'llaydi — eski
cheklar yangi to'lovlar jadvaliga avtomatik ko'chiriladi. Sinov: `node scripts/smoke-v4.mjs` (39 ta tekshiruv).

**Halol cheklov:** to'g'ridan-to'g'ri onlayn NKM / OFD ulanishi va to'lov terminali bilan avtomatik
bog'lanish yo'q — bular sizning fiskal modul va bank/provayderingizga bog'liq. Tizim ular uchun
kerakli ma'lumotni tayyorlaydi (MXIK, QQS, naqd/naqdsiz ajratish) va natijani (fiskal belgi) saqlaydi.

## Tarkibi

| Qism | Texnologiya | Papka |
|---|---|---|
| API | Hono 4 (TypeScript), Cloudflare Worker | `worker/` |
| Ma'lumotlar bazasi | Cloudflare D1 (SQLite) | `migrations/` |
| Interfeys | React 19 + Ant Design 6 + Recharts, Vite | `src/` |
| Fon vazifalari | Cron Triggers (Telegram navbati, kunlik hisobot) | `worker/index.ts` |

Bitta Worker ham API'ni (`/api/*`), ham interfeysni (static assets) tarqatadi — alohida server,
Nginx yoki Gunicorn kerak emas.

## Rollar

| Rol | Nima qila oladi |
|---|---|
| Ofitsiant | Chek ochadi, taom qo'shadi (oshxonaga yuboradi), o'z cheklarini ko'radi, chegirma ≤ 20% |
| Oshpaz | Oshxona/bar ekrani: yangi → tayyorlanmoqda → tayyor |
| Kassir | Ofitsiant huquqlari + smena, to'lov qabul qilish, oshxona ekrani |
| Menejer | Hammasi + menyu, stollar, hisobotlar, katta chegirma, tayyor taom/chekni bekor qilish, PIN bilan tasdiq |
| Admin | Hammasi + xodimlar va sozlamalar |

Menejer tasdig'i (qo'llanma 14.9): ofitsiant/kassir chegaradan katta chegirma bersa yoki oshxona
boshlagan taomni bekor qilsa, ekranda menejer login + PIN so'raladi.

## Lokal ishga tushirish

Node.js 20+ kerak.

```bash
npm install
npm run db:migrate:local      # jadvallarni yaratadi (.wrangler/state ichida)
npm run db:seed:local         # demo menyu, 19 stol va 5 ta demo xodim (ixtiyoriy)
npm run build                 # interfeysni dist/ ga yig'adi
npx wrangler dev              # http://localhost:8787
```

Demo loginlar (parol hammasida `demo1234`, menejer PIN `1234`):
`admin`, `menejer`, `kassir`, `ofitsiant`, `oshpaz`.
Demo ma'lumotsiz boshlasangiz, birinchi ochilishda admin hisobini yaratish oynasi chiqadi.

Interfeysni tahrirlash paytida: `npm run dev` (Vite 5173 + API 8787, avtomatik yangilanadi).

API sinovi (demo seed bilan): `node scripts/smoke.mjs http://localhost:8787` — 30 ta tekshiruv,
`node scripts/smoke-v4.mjs http://localhost:8787` — v4 funksiyalari, 39 ta tekshiruv.

## Cloudflare'ga joylash (deploy)

1. Cloudflare hisobiga kiring: `npx wrangler login`
2. D1 bazasini yarating: `npx wrangler d1 create restoran-pos`
   Chiqqan `database_id` ni `wrangler.jsonc` dagi `00000000-...` o'rniga qo'ying.
3. Jadvallarni yarating: `npm run db:migrate:remote`
4. JWT kaliti (uzun tasodifiy satr): `npx wrangler secret put JWT_SECRET`
   (masalan `openssl rand -base64 48` natijasini kiriting)
5. Joylash: `npm run deploy` → `https://restoran-pos.<sizning-subdomen>.workers.dev`
6. Saytni oching — birinchi admin hisobini yarating, keyin Boshqaruv bo'limida zal, stol,
   menyu va xodimlarni qo'shing.

Ixtiyoriy — Telegram:
```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN   # @BotFather dan
npx wrangler secret put TELEGRAM_CHAT_ID     # guruh ID si, masalan -1001234567890
```
Keyin Boshqaruv → Sozlamalar → "Sinov xabari".

O'z domeningiz: Cloudflare Dashboard → Workers → restoran-pos → Settings → Domains & Routes.

**Bepul tarif yetadimi?** Kichik restoran (2-5 qurilma) uchun odatda yetadi. Bepul tarifda
Workers kuniga 100 000 so'rov, D1 kuniga 5 mln o'qilgan va 100 000 yozilgan qator beradi va
2026-yildan bu kunlik chegaralar qat'iy qo'llanadi (limitga yetsa so'rovlar rad etiladi).
Ekranlar 5-15 soniyada yangilanadi, har daqiqalik cron kuniga 1 440 so'rov oladi. 10+ qurilma
yoki band restoran uchun Workers Paid ($5/oy) ga o'tish tavsiya etiladi — ish paytida limitga
urilib qolmaslik uchun. Joriy narxlar: https://developers.cloudflare.com/d1/platform/pricing/

## Qo'llanmadan farqlar va sabablari

| Qo'llanma | Bu loyiha | Sabab |
|---|---|---|
| Django 6 + DRF, Gunicorn, Nginx | Hono (TypeScript) Worker | Cloudflare Workers Python/Django ni to'liq ishga tushirmaydi; Hono — Workers uchun yengil, tezkor freymvork |
| PostgreSQL 18 | D1 (SQLite) | Cloudflare'ning o'z bazasi, alohida server kerak emas |
| `Decimal(12,2)` / `Decimal(12,3)` | INTEGER: tiyin va mingdan bir | SQLite'da aniq o'nlik tur yo'q; butun son yaxlitlash xatosiz |
| `select_for_update()` qulf | `db.batch()` (tranzaksiya) + `CHECK (stock >= 0)` + triggerlar + shartli `UPDATE ... WHERE status='open'` | D1 da qatorni qulflash yo'q; bularning hammasi "oxirgi porsiya" va "ikki marta to'lash" muammosini hal qiladi |
| Django Group bilan 4 rol | 5 rol: admin, menejer, kassir, ofitsiant, oshpaz | Restoranda ofitsiant va oshpaz alohida ishlaydi |
| Sale (kassa) + Order (onlayn) | Bitta `orders` (zalda / olib ketish / yetkazish) | Restoranda chek ochiladi, to'ldiriladi, keyin to'lanadi |
| simplejwt | `hono/jwt` (HS256) + `token_version` | Logout yoki xodim bloklanganda barcha tokenlar darhol bekor bo'ladi |
| bcrypt/argon2 | PBKDF2-SHA256, 100 000 iteratsiya (Web Crypto) | Workers'da mavjud standart algoritm |
| systemd timer + Celery o'rniga outbox | Cron Trigger + `notifications` jadvali (outbox) | Qo'llanma 13.8 dagi outbox g'oyasi saqlangan |
| Rasm yuklash (Pillow) | Rasm URL maydoni | Keyingi bosqichda R2 ga yuklash qo'shiladi |

**Qo'llanmada yo'q, qo'shilgan (restoran uchun):** zal va stollar, ochiq chek, oshxona/bar
ekrani (KDS) va taom holatlari, "oshxonaga yuborish" partiyalari, oshpazga izoh, xizmat haqi (%),
stolni almashtirish, bir stolda bir nechta chek, olib ketish va yetkazib berish, "hisob"
(to'lovgacha chop etiladigan chek), stop-list (tugagan taomlar), ofitsiantlar hisoboti.

**Qo'llanma qoidalari saqlangan:** narx faqat bazadan olinadi (7.8), dona taomga kasr miqdor
taqiqlangan, zaxira yetmasa tushunarli xabar, chegirma ≤100% va ≤ summa, xodim chegarasi 20%
(sozlanadi), naqd ≥ to'lov, chek kichraygach chegirma foizini qayta tekshirish (9.8),
idempotent `client_id` (16.8), smena va X/Z hisobot (14.14), audit jurnali (15.12), login
urinishlarini cheklash va 5 xatodan keyin 15 daqiqa bloklash (15.6), 30 daqiqa faolsizlikdan keyin
avtomatik chiqish (15.5), parol siyosati (15.4), CSV injection himoyasi (15.9), yagona xato
formati `{detail, fields}` (7.7).

## Keyingi bosqichlar (rejada)

1. ✅ v5: internetsiz ishlash lokal server orqali. Keyingisi: lokal server ham o'chganda telefonning o'zida navbat (PWA + IndexedDB)
2. Fiskal modul / OFD bilan to'g'ridan-to'g'ri ulanish (E-POS, Multikassa va h.k.) va UzQR dinamik QR API
3. Telegram-bot orqali onlayn buyurtma va yetkazib berish (kuryer holatlari), QR-menyudan buyurtma
4. Yarim tayyor mahsulotlar (zagotovka), yetkazib beruvchilar va ESF kirimi
5. Ish vaqti (tabel) va ish haqi, bir nechta filial

## Fayllar

```
migrations/0001_init.sql   sxema, triggerlar, standart sozlamalar
worker/index.ts            marshrutlar, xatolar, cron
worker/lib/orders.ts       chek biznes qoidalari (qo'llanmadagi sales/services.py)
worker/lib/auth.ts         parol, JWT, rollar, menejer tasdig'i, cheklash
worker/routes/*.ts         API: auth, menu, orders (+kitchen), shifts, reports, admin
src/pages/*                zal, chek, oshxona, cheklar, smena, profil
src/admin/*                hisobotlar, menyu, stollar, xodimlar, sozlamalar, audit
worker/routes/catalog.ts   modifikatorlar, ingredientlar, texnologik karta (v4)
worker/routes/guests.ts    mijozlar, bonus, bron (v4)
worker/routes/public.ts    QR-menyu (v4)
migrations/0002_v4.sql     v4 jadvallari
scripts/smoke.mjs          API oqim sinovi
scripts/smoke-v4.mjs       v4 sinovi
scripts/make-demo-seed.mjs demo ma'lumot generatori
local/server.ts            lokal server: HTTP + WebSocket + statik fayllar + fon vazifalari (v5)
local/d1.ts                D1 API ning node:sqlite dagi o'rinbosari (v5)
local/sync.ts              bulutga yuborish navbati, birinchi ulanish va import (v5)
local/migrate.ts           migratsiyalarni lokal bazaga qo'llash (v5)
worker/routes/sync.ts      bulut tomoni: /api/sync/*, ko'zgu rejimi (v5)
migrations/0003_sync.sql   sinxronizatsiya uchun trigger o'zgarishi (v5)
start-local.bat / .sh      lokal serverni bir tugma bilan ishga tushirish (v5)
scripts/sync-compare.mjs   lokal baza va bulutni solishtirish (v5)
LOKAL-SERVER.md            Wi-Fi rejimi yo'riqnomasi (v5)
```
