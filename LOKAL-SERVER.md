# Wi‑Fi rejimi: internetsiz ishlash (lokal server)

Internet uzilib qolsa ham restoran to'xtamasligi uchun POS restoranning o'zidagi kompyuterda
ishlaydi. Ofitsiantlar telefonini restoran Wi‑Fi'iga ulab, brauzerda shu kompyuter manzilini
ochadi. Buyurtma oshxona ekraniga va kassaga **internetsiz**, bir soniyada yetib boradi.
Internet qaytganda hamma ma'lumot Cloudflare bulutiga o'zi yuboriladi va egasi hisobotlarni
istalgan joydan ko'radi.

```
  Ofitsiant telefoni ─┐
  Ofitsiant telefoni ─┼── Wi‑Fi router ── Kassa kompyuteri (lokal server + baza)
  Oshxona planshet  ──┘     (internet shart emas)        │
                                                          └── internet bo'lganda ──> Cloudflare bulut
                                                                                    (hisobotlar, zaxira)
```

## 1. Nima kerak

| | |
|---|---|
| Kompyuter | Kassadagi Windows 10/11 kompyuter yoki mini‑PC (2 GB RAM yetadi). Linux/macOS ham bo'ladi |
| Node.js | **22 LTS** yoki yangisi — https://nodejs.org (o'rnatishda hammasini "Next") |
| Router | Oddiy Wi‑Fi router. Internet bo'lmasa ham Wi‑Fi ishlayveradi |
| Telefonlar | Istalgan smartfon, Chrome yoki Safari. Ilova o'rnatish shart emas |
| Tavsiya | Kompyuter va router uchun UPS (tok o'chsa ham 15‑30 daqiqa ishlaydi) |

## 2. O'rnatish (bir marta, internet bilan)

1. Zipni masalan `C:\restoran-pos` papkasiga oching.
2. Node.js o'rnating.
3. `start-local.bat` ni ikki marta bosing. Birinchi safar kutubxonalar yuklanadi (3‑5 daqiqa).
   Oynada shunday yozuv chiqadi:
   ```
   Restoran POS — lokal server ishga tushdi
   Shu kompyuterda:  http://localhost:8080
   Telefonlardan:    http://192.168.1.10:8080
   ```
   va telefon bilan skanerlash uchun QR kod.
4. Windows "Brandmauer" (Firewall) so'rasa — **Private networks (Shaxsiy tarmoq)** ga ruxsat bering.
5. Kompyuterda brauzerda `http://localhost:8080` ni oching. Yangi baza bo'lsa birinchi admin hisobini yarating
   (yoki pastdagi 3-qadamda bulutdan ko'chiring).

Demo bilan sinab ko'rish uchun (bo'sh bazaga): `npm run local:seed` (parol `demo1234`).

## 3. Bulutga ulash (tavsiya etiladi)

Bulut — zaxira nusxa va egasi uchun masofadan hisobotlar.

1. Cloudflare → Workers & Pages → `restoran-pos` → **Settings → Variables and Secrets → Add**:
   Type **Secret**, Name `SYNC_KEY`, Value: kamida 32 belgili tasodifiy satr (parol generatoridan) → Deploy.
2. Kompyuterdagi `local.config.json` faylini Bloknot bilan oching (birinchi ishga tushganda o'zi yaratiladi):
   ```json
   {
     "port": 8080,
     "db": "data/pos.db",
     "jwt_secret": "…o'zi yaratilgan, o'zgartirmang…",
     "tz_offset_minutes": 300,
     "cloud_url": "https://restoran-pos.SIZNING-SUBDOMEN.workers.dev",
     "sync_key": "1-qadamdagi SYNC_KEY bilan aynan bir xil",
     "telegram_bot_token": "",
     "telegram_chat_id": ""
   }
   ```
   Telegram xabarlari endi lokal serverdan yuboriladi — bulutdagi bilan bir xil token va chat ID ni yozing.
3. Serverni qayta ishga tushiring (oynani yopib, `start-local.bat` ni qayta bosing).

Birinchi ulanishda server o'zi tanlaydi:

| Holat | Nima bo'ladi |
|---|---|
| Bulutda ma'lumot bor, kompyuterdagi baza bo'sh | Hamma narsa (menyu, xodimlar, cheklar, mijozlar…) bulutdan kompyuterga ko'chiriladi |
| Bulut bo'sh, kompyuterda ma'lumot bor | Hamma narsa bulutga yuklanadi |
| Ikkalasida ham ma'lumot bor | To'xtaydi va xabar beradi — `data/pos.db` ni o'chirib qayta ishga tushiring, ma'lumot bulutdan olinadi |

Shundan keyin bulut **"ko'zgu" rejimiga** o'tadi: u yerda hisobot, cheklar tarixi, ombor qoldig'ini ko'rish
mumkin, lekin buyurtma va to'lov faqat restorandagi lokal serverda qilinadi (ikki joyda bir vaqtda
o'zgartirilib, ma'lumot chalkashmasligi uchun). Bulut sahifasida tepada ko'k ogohlantirish ko'rinadi.

## 4. Telefonlarni ulash

1. Kompyuterda: **Boshqaruv → Telefonlarni ulash (Wi‑Fi)**. U yerda QR kod va manzil bor.
2. Telefonni restoran Wi‑Fi'iga ulang, kamerani QR kodga tuting (yoki brauzerga `http://192.168.1.10:8080` yozing).
3. Ofitsiant o'z logini bilan kiradi. Brauzer menyusidan **"Bosh ekranga qo'shish"** qilsangiz, ilova kabi ochiladi.

Manzil o'zgarib qolmasligi uchun routerda kompyuterga doimiy IP bering
(router sozlamalari → DHCP → "Address reservation" / "Static lease").

## 5. Internet uzilganda nima bo'ladi

| | Internet bor | Internet yo'q |
|---|---|---|
| Buyurtma, oshxona ekrani, chek chiqarish | ✅ | ✅ (Wi‑Fi orqali) |
| Naqd va karta terminali (Uzcard/Humo/Visa) | ✅ | ✅ |
| UzQR, Click, Payme, Uzum | ✅ | ⛔ vaqtincha o'chiriladi (tasdiqlab bo'lmaydi) |
| Fiskal chek | ✅ | ⏳ navbatga tushadi: internet qaytgach "fiskallanmagan cheklar" ro'yxatidan chiqariladi |
| Telegram xabarlari | ✅ | ⏳ navbatda turadi, keyin yuboriladi |
| Bulutdagi hisobotlar | ✅ (bir necha soniyada) | ⏳ internet qaytganda yangilanadi |

Sarlavhadagi belgi holatni ko'rsatadi: **Lokal · onlayn** (yashil), **Sinxron: N** (yuborilmoqda),
**Lokal · internet yo'q** (qizil). Hech narsa yo'qolmaydi: har bir o'zgarish avval kompyuterdagi bazaga yoziladi.

## 6. Kompyuter yoqilganda o'zi ishga tushishi

1. `Win + R` → `shell:startup` → Enter.
2. Ochilgan papkaga `start-local.bat` ning **yorlig'ini** (Ярлык / Shortcut) qo'ying.
3. Windows sozlamalarida kompyuter **uyquga ketmasin** (Power → Sleep: Never).

`start-local.bat` server to'xtab qolsa uni 5 soniyada qayta ishga tushiradi.

## 7. Zaxira nusxa

Asosiy baza: `data\pos.db`. Bulut ulangan bo'lsa u ham to'liq nusxa. Qo'shimcha ehtiyot uchun
haftada bir marta serverni to'xtatib, `data` papkasini fleshkaga nusxalang.
Bulut bilan bir xilligini tekshirish: `node scripts/sync-compare.mjs data/pos.db <cloud_url> <sync_key>`.

## 8. Yangi versiyaga yangilash

1. Serverni to'xtating. `data\` papkasi va `local.config.json` faylini **o'chirmang**.
2. Yangi zip ichidagi fayllarni ustidan yozing.
3. `npm install`, keyin `npm run build` va `npm run local:build` (yoki `dist` va `local\dist` papkalarini o'chirib, `start-local.bat`).
   Bazaga yangi migratsiyalar ishga tushganda o'zi qo'llanadi.

## 9. Muammolar

| Belgi | Yechim |
|---|---|
| Telefonda sahifa ochilmaydi | Telefon **mehmonlar** emas, xodimlar Wi‑Fi'ida bo'lsin; Firewall'da Node.js ga Private ruxsat; manzil `http://` bilan (https emas) |
| "Bulutda ham, lokal bazada ham ma'lumot bor" | 3-bo'limdagi jadvalga qarang |
| "Sinxronizatsiya kaliti noto'g'ri" | Cloudflare'dagi `SYNC_KEY` va `local.config.json` dagi `sync_key` bir xil emas |
| Bulutda "Bu bulut nusxasi" xatosi | Bu to'g'ri: o'zgartirishlar restorandagi lokal serverda qilinadi |
| Lokal serverdan butunlay voz kechish | Lokal server oxirgi marta to'liq sinxron bo'lganini tekshiring ("Telefonlarni ulash" sahifasi: 0 ta yuborilmagan), keyin: `curl -X POST <cloud_url>/api/sync/release -H "x-sync-key: <SYNC_KEY>"` |

## 10. Bilish kerak bo'lgan cheklovlar

- Bitta restoranda **bitta** lokal server bo'lishi kerak (ikkitasi bir bulutga ulanmasin).
- Kassa kompyuteri o'chsa telefonlar ham ishlamaydi — UPS qo'ying.
- Lokal tarmoqda aloqa `http` (shifrlanmagan). Xodimlar Wi‑Fi'ini parol bilan yoping, mehmonlarga **alohida**
  (Guest) Wi‑Fi bering. Hamma kirishlar baribir login/parol va rollar bilan himoyalangan.
- Internet uzoq vaqt yo'q bo'lganda bulutdagi hisobotlar eskiradi — eng yangi hisobot lokal serverda
  (Boshqaruv → Hisobotlar).
