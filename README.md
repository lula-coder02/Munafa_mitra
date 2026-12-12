<div align="center">

# MunafaMitra

### Smart Kirana POS — Barcode Billing, Profit Tracking & Udhaar Khata

Dukaan ka hisab, phone par. Billing, munafa, stock aur udhaar — sab ek jagah.

[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Hackathon](https://img.shields.io/badge/Rack%20It%20Up-2026-10553B?style=flat-square)](https://rackitup.karmaenterprises.tech)

**Live Demo:** _deployment URL yahan daalo_

Built for **Rack It Up 2026** — Local Business & Commerce theme, with **OxCode** as the AI coding partner.

</div>

---

<div align="center">「 WHY MUNAFAMITRA 」</div>

India ki lakhon kirana dukaanen aaj bhi copy-pen par hisab rakhti hain — bill galat, udhaar bhool jate hain, aur din ke aakhir me pata hi nahi chalta munafa kitna hua. Bade POS software mehange hain aur seekhne me mushkil.

MunafaMitra ek phone-first web app hai jo chhoti dukaan ko wahi deta hai jo bade store ko milta hai — barcode billing, live profit, stock alerts aur udhaar khata — bina koi hardware kharide.

---

<div align="center">「 FEATURES 」</div>

- **Barcode Billing** — phone camera se live barcode scan, item seedha bill me add
- **Manual Billing** — search aur category se item add, quantity stepper, instant total
- **Loose Items** — atta, dal, cheeni jaise weight wale item per-kg rate par
- **Teen Payment Options** — Cash (change calculation ke saath), Online (UPI QR, exact amount), Udhaar
- **WhatsApp Bill** — customer ka number poochh kar bill seedha WhatsApp par bhejta hai
- **Udhaar Khata** — customer-wise pending amount, ek tap par WhatsApp reminder, mark paid
- **Live Dashboard** — aaj ki sales, aaj ka profit, pending udhaar, low-stock alerts
- **Stock Management** — cost price, selling price, margin aur low-stock warning ke saath
- **Receipts** — PDF download aur thermal-printer ready bill
- **Email OTP Signup** — verified email par hi naya shop account banta hai
- **PIN Sign In + Lockout** — 5 galat PIN tries par account 5 ghante ke liye lock
- **Forgot PIN** — email OTP se PIN reset, bina support ko message kiye
- **Private Shop Workspace** — har dukaan ka apna alag MongoDB database
- **Phone-First Design** — mobile par perfect, desktop par bhi saaf; koi horizontal scroll nahi

---

<div align="center">「 HOW IT WORKS 」</div>

1. **Sign Up** karo — email, shop name aur 4–6 digit PIN daalo, email par aaya OTP verify karo
2. **Sign In** karo — email aur Shop PIN se apna workspace kholo
3. **Bill banao** — barcode scan karo ya item search karke add karo
4. **Pay dabao** — Cash, Online (UPI QR) ya Udhaar chuno
5. **Bill bhejo** — customer ka number daalo, bill WhatsApp par chala jayega
6. **Dashboard dekho** — din ki sales, profit aur udhaar hamesha updated

---

<div align="center">「 TECH STACK 」</div>

<details>
<summary>Stack details</summary>

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript (phone-first, no framework) |
| Backend | Node.js + Express (ES Modules) |
| Database | MongoDB (ek isolated database per shop) |
| Barcode | `html5-qrcode` (camera), local lookup + Open Food Facts fallback |
| Payments | UPI QR (`upi://pay` with exact amount) |
| Messaging | WhatsApp deep links (`wa.me`) |
| Receipts | `html2canvas` + `jsPDF`, thermal-printer ready markup |
| Security | Helmet CSP, rate limiting, signed HttpOnly session cookie, input validation |
| AI Coding Partner | OxCode (commits carry the OxCode co-author trailer) |

</details>

---

<div align="center">「 RUN LOCALLY 」</div>

<details>
<summary>Setup steps</summary>

```bash
git clone https://github.com/lula-coder02/Munafa_mitra.git
cd Munafa_mitra
npm install
cp .env.example .env
# .env kholein aur MONGODB_URI, EMAIL_USER, EMAIL_PASS, SESSION_SECRET bharein
npm start
```

Phir browser me kholo: `http://localhost:4000`

> OTP email bhejne ke liye `EMAIL_USER` (Gmail address) aur `EMAIL_PASS` (Gmail App Password) chahiye. Bina inke signup OTP send nahi hoga.

</details>

---

<div align="center">「 CONFIGURATION 」</div>

<details>
<summary>Environment variables</summary>

| Variable | Kaam |
|---|---|
| `PORT` | Server port (default `4000`) |
| `NODE_ENV` | `development` ya `production`. Production me HSTS, HTTPS redirect, secure cookies aur internal test pages block on ho jate hain |
| `MONGODB_URI` | MongoDB connection string |
| `SESSION_SECRET` | Session cookie sign karne ki key (32+ chars). Production me **required** |
| `EMAIL_USER` | Gmail address jisse OTP mail jata hai |
| `EMAIL_PASS` | Gmail App Password |
| `APP_NAME` | App ka display name (default `Munafa Mitra`) |
| `DEFAULT_BG_URL` | Landing page ka background image URL |
| `CONTACT_INSTAGRAM` / `CONTACT_TELEGRAM` / `CONTACT_X` / `CONTACT_WHATSAPP` | Footer aur contact section ke links |
| `ALLOWED_ORIGINS` | Comma-separated extra origins jo API call kar sakte hain (same-origin hamesha allowed) |
| `APP_URL` | Deployment ka public HTTPS URL, HTTP→HTTPS redirect ke liye |

> **Privacy warning:** Apni asal `.env` file kabhi commit mat karna. Repo me sirf `.env.example` rakho, bina kisi real password ya connection string ke. `.env`, `node_modules/` aur log files `.gitignore` me already ignored hain.

</details>

---

<div align="center">「 API 」</div>

<details>
<summary>Endpoints</summary>

| Method | Endpoint | Kaam |
|---|---|---|
| `GET` | `/api/config` | App name, background aur contact info |
| `GET` | `/api/catalog/:barcode` | Barcode se item ka naam lookup |
| `POST` | `/api/catalog/upsert` | Catalog me item add/update (session required) |
| `POST` | `/api/auth/request-otp` | Signup OTP bhejna |
| `POST` | `/api/auth/verify-otp` | Signup OTP verify karke account banana |
| `POST` | `/api/auth/forgot-pin/request-otp` | PIN reset OTP bhejna |
| `POST` | `/api/auth/forgot-pin/reset` | OTP verify karke naya PIN set karna |
| `POST` | `/api/workspace/load` | Email + PIN se sign in aur workspace load |
| `POST` | `/api/workspace/save` | Inventory aur bills save (signed session required) |

</details>

---

<div align="center">「 PROJECT STRUCTURE 」</div>

<details>
<summary>Folder layout</summary>

```
Munafa_mitra/
├── server.js              # Express server, auth + workspace API
├── config/
│   ├── db.js              # Per-shop MongoDB database resolution
│   ├── security.js        # Sessions, NoSQL guard, OTP, bot check
│   ├── validation.js      # Input validation + document normalisation
│   ├── logger.js          # Structured event logging
│   ├── mailer.js          # OTP email delivery
│   └── emailGuard.js      # Disposable email blocking
├── routes/
│   └── catalog.js         # Barcode catalog lookup + upsert
├── data/
│   └── popularCatalog.js  # Seeded kirana barcode catalog
└── public/
    ├── index.html         # App entry
    ├── css/               # base, navbar, landing, workspace, auth, legal, responsive
    ├── js/                # main, auth, billing, inventory, scanner, state
    ├── partials/          # navbar, landing, workspace, modals, icons
    ├── images/            # Hero and background images
    ├── privacy.html       # Privacy Policy
    ├── terms.html         # Terms & Conditions
    ├── robots.txt         # Crawler rules
    ├── sitemap.xml        # Sitemap
    └── llms.txt           # AI search / GEO description
```

</details>

---

<div align="center">「 SECURITY 」</div>

- Email OTP verification se hi account banta hai; disposable email domains blocked hain
- PIN sign in par **5 galat tries → 5 ghante ka lock**
- Password/PIN aur OTP logs me kabhi nahi likhe jate
- Har dukaan ka data alag MongoDB database me — koi cross-shop access nahi
- Signed HttpOnly session cookie se workspace writes bind hote hain
- API par rate limiting, strict CORS aur NoSQL injection guard
- Camera permission sirf local barcode scanning ke liye use hoti hai

Privacy ke baare me: [Privacy Policy](public/privacy.html) · [Terms & Conditions](public/terms.html)

---

<div align="center">「 CONTACT 」</div>

<div align="center">

**Lula Coder** — Web Developer, Jorhat

[Website](https://lulacoder.xyz) · [GitHub](https://github.com/lula-coder02) · [Instagram](https://www.instagram.com/mr_lulacoder) · [Telegram](https://t.me/dr_nginx)

MunafaMitra — har dukaan ka munafa, ab phone par.

</div>
