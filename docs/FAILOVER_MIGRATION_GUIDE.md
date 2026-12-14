# คู่มือย้าย DmCare ไประบบ Auto-Failover (VPS สิงคโปร์ หลัก + Railway สำรอง + DB กลาง)

คู่มือฉบับจับมือทำสำหรับย้าย `app.dmcare.app` ไปใช้สถาปัตยกรรม **Active-Passive Auto-Failover**:
- **Server หลัก (Primary):** VPS สิงคโปร์ (DigitalOcean / Vultr + Coolify) — รับงาน 100%
- **Server สำรอง (Standby):** Railway ตัวเดิม — นอนรอเฉย ๆ และรับงานอัตโนมัติใน 30–60 วิเมื่อ Server หลักล่มหรือเน็ตไป `api.line.me` หลุด
- **ฐานข้อมูลกลาง (Shared DB):** Managed PostgreSQL โซน Singapore — ทั้ง 2 Server ใช้ข้อมูลชุดเดียวกัน แชทไม่หายและแอดมินไม่หลุด Login
- **ตัวสลับอัตโนมัติ:** Cloudflare Load Balancer ตรวจชีพจรผ่าน `GET /health/failover` ทุก 30 วินาที

---

## ขั้นที่ 1: สร้างฐานข้อมูลกลาง (Managed PostgreSQL โซน Singapore)

แนะนำ **DigitalOcean Managed PostgreSQL (Region: Singapore `SGP1`)** (เริ่ม ~$15/เดือน, มี Daily Auto-Backup) หรือ **Supabase Pro / Neon (Singapore)**

1. กด **Create → Databases → PostgreSQL**
2. เลือก Region: **Singapore (`SGP1`)** (สำคัญมาก ต้องอยู่สิงคโปร์เพื่อให้ใกล้ไทยและใกล้ VPS)
3. เลือกแพ็กเกจเริ่มต้น: **Basic · 1 GB RAM / 1 vCPU / 10 GB Disk** (รองรับได้สบายหลายแสนข้อความ ขยายทีหลังได้ไม่ต้องย้าย)
4. สร้างเสร็จแล้ว กดก๊อปปี้ **Connection String** (รูปแบบ `postgresql://doadmin:PASSWORD@HOST:25060/defaultdb?sslmode=require`) เก็บไว้เป็น `NEW_DATABASE_URL`
   - *หมายเหตุ DigitalOcean:* ถ้าเปิด **Trusted Sources** ให้เพิ่ม IP ของ VPS และเปิดอนุญาตเชื่อมต่อจาก Railway (หรือปิด Trusted Sources ชั่วคราวแล้วใช้รหัสผ่าน + SSL บังคับแทน เพื่อให้ Railway Failover ต่อได้ทุกเมื่อ)

---

## ขั้นที่ 2: ตั้ง VPS สิงคโปร์ (Server หลัก) + ลง Coolify

1. สร้าง **DigitalOcean Droplet** (หรือ Vultr High Frequency):
   - Region: **Singapore (`SGP1`)** (ถ้าอยู่ค่ายเดียวกับ DB จะเร็วที่สุด `< 5ms`)
   - OS: **Ubuntu 24.04 LTS**
   - สเปกแนะนำ: **2 vCPU / 4 GB RAM / 80 GB SSD** (~$24/เดือน) *(หรือเริ่ม 2 GB RAM ~$12/เดือนก่อนแล้วอัปทีหลังได้)*
2. SSH เข้า VPS แล้วติดตั้ง **Coolify** (หน้าเว็บจัดการคล้าย Railway ฟรี 100%):
   ```bash
   curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
   ```
3. เปิดหน้า Coolify (`http://<VPS_IP>:8000`) → สร้างบัญชีแอดมิน Coolify → ผูก GitHub App กับ repo `aapmarketing69/dmcareinbox` (branch `main`)
4. กด **New Resource → Private Repository (GitHub App)** → เลือก `dmcareinbox`:
   - Build Pack: **Dockerfile** (ระบบอ่าน `Dockerfile` อัตโนมัติ, Port `3000`)
   - Domains: ใส่ `https://origin-vps.dmcare.app,https://app.dmcare.app`
     *(เพิ่ม DNS A Record ใน Cloudflare ชื่อ `origin-vps` ชี้ไป IP ของ VPS — ปิดเมฆส้ม / DNS Only หรือเปิดตามตั้งค่า Coolify เพื่อให้ Coolify ออกใบรับรอง SSL ได้)*
5. ใส่ **Environment Variables** ใน Coolify ให้ครบเหมือน Railway ทุกตัว:
   - **ต้องตรงกับ Railway เป๊ะ 100% (ห้ามเปลี่ยน!):**
     - `ENCRYPTION_KEY`
     - `SESSION_SECRET`
   - **ก๊อปจาก Railway มาวางเหมือนเดิม:**
     - `NODE_ENV=production`
     - `PORT=3000`
     - `HOST=0.0.0.0`
     - `BRAND_NAME=DmCare`
     - `PUBLIC_BASE_URL=https://app.dmcare.app`
     - `LIVE_DELIVERY_ENABLED=true`
     - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`
     - `SOIDAO_BASE_URL`, `SOIDAO_BRIDGE_SECRET`
     - `FB_VERIFY_TOKEN`, `FB_APP_SECRET`, `GEMINI_API_KEY` (ถ้าใช้)
   - **ค่าที่ตั้งใหม่สำหรับ VPS:**
     - `DATABASE_URL` = ใส่ `NEW_DATABASE_URL` (จากขั้นที่ 1)
     - `SERVER_LABEL=vps-sgp1`
6. กด **Deploy** แล้วเปิดเช็ก `https://origin-vps.dmcare.app/health/failover`
   - ต้องขึ้น `"status": "ok"`, `"serverLabel": "vps-sgp1"`, `"db": { "ok": true }`, `"lineApi": { "ok": true }`

---

## ขั้นที่ 3: ย้ายข้อมูลจาก Railway Postgres → DB กลาง (ทำช่วงดึก ตี 2–ตี 5 · หยุดแค่ 5–10 นาที)

### เตรียมเครื่องมือบน Mac (ทำล่วงหน้าได้เลย)
```bash
brew install libpq
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
pg_dump --version
```

### ตอนย้ายจริง (Cutover)
1. ก๊อปปี้ `DATABASE_PUBLIC_URL` จาก Railway → PostgreSQL Service → แท็บ **Variables**
2. ดูดฐานข้อมูลทั้งหมดออกมาจาก Railway:
   ```bash
   pg_dump "RAILWAY_PUBLIC_DATABASE_URL" --no-owner --no-acl -Fc -f dmcare_backup.dump
   ```
3. อัดขึ้น DB กลางตัวใหม่ (DigitalOcean / Neon / Supabase):
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl -d "NEW_DATABASE_URL" dmcare_backup.dump
   ```
4. **ตั้งค่า Railway ตัวเดิมให้เป็น Standby Failover:**
   - เข้า Railway → Service แอป DmCare → แท็บ **Variables**
   - เปลี่ยน `DATABASE_URL` → ใส่ `NEW_DATABASE_URL` (DB กลางตัวเดียวกับ VPS!)
   - เพิ่ม `SERVER_LABEL=railway-backup`
   - กด Redeploy (ตอนนี้ทั้ง VPS และ Railway ชี้ไป DB กลางตัวเดียวกัน 100% แล้ว)
5. **ตรวจความเรียบร้อยทั้ง 2 เครื่อง:**
   - เปิด `https://origin-vps.dmcare.app/health/failover` → ต้องได้ `200 OK` (`vps-sgp1`)
   - เปิด `https://<YOUR-RAILWAY-URL>.up.railway.app/health/failover` → ต้องได้ `200 OK` (`railway-backup`)

---

## ขั้นที่ 4: ตั้ง Cloudflare Load Balancer (Auto-Failover อัตโนมัติ)

เข้า **Cloudflare Dashboard → เลือกโดเมน `dmcare.app` → Traffic → Load Balancing** (~$5/เดือน):

1. **สร้าง Monitor (`dmcare-failover-monitor`):**
   - Type: `HTTPS`
   - Path: `/health/failover`
   - Port: `443`
   - Interval: `30 seconds`
   - Timeout: `5 seconds`
   - Retries: `2`
   - Expected Code: `200`
   - Header (สำคัญ): `Host: app.dmcare.app` (ถ้า Origin ใช้ Hostname นี้)
2. **สร้าง Pool 1 — `dmcare-primary-vps`:**
   - Origin Name: `vps-sgp1`
   - Origin Address: `origin-vps.dmcare.app` (หรือ IP VPS)
   - Monitor: เลือก `dmcare-failover-monitor`
3. **สร้าง Pool 2 — `dmcare-backup-railway`:**
   - Origin Name: `railway-backup`
   - Origin Address: `<YOUR-RAILWAY-URL>.up.railway.app`
   - Monitor: เลือก `dmcare-failover-monitor`
4. **สร้าง Load Balancer ชื่อ `app.dmcare.app`:**
   - *หมายเหตุ:* ถ้ามี CNAME เดิมชื่อ `app` ในหน้า DNS ให้ลบหรือให้ Load Balancer แทนที่ได้เลย
   - Proxy Status: **Proxied (เมฆส้ม)**
   - **Order of Pools:**
     1. `dmcare-primary-vps` (หลัก)
     2. `dmcare-backup-railway` (สำรอง)
   - **Fallback Pool:** `dmcare-backup-railway`
   - **Traffic Steering:** เลือก **Off (Failover)** — สำคัญมาก! เพื่อให้รับงานทีละ 1 เครื่องแบบ Active-Passive

---

## ขั้นที่ 5: ซ้อมทดสอบ Failover จริง (ใช้เวลา 3 นาที)

1. เปิด `https://app.dmcare.app/health` → ต้องขึ้น `"serverLabel": "vps-sgp1"`
2. ลองกด **Stop** แอป DmCare บน Coolify (VPS) ชั่วคราว
3. รอ **45–60 วินาที** แล้วรีเฟรช `https://app.dmcare.app/health`
   - ต้องเปลี่ยนเป็น `"serverLabel": "railway-backup"` โดยอัตโนมัติ!
   - ลองส่งข้อความทดสอบเข้า LINE OA → ต้องส่งได้ปกติ และไม่ต้อง Login ใหม่
4. กด **Start** แอปบน Coolify กลับมา → รอ ~60 วิ → `https://app.dmcare.app/health` จะกลับมาเป็น `"serverLabel": "vps-sgp1"` เอง!
5. **เก็บ Railway Postgres เดิมไว้เฉย ๆ 3 วัน** พอชัวร์ว่าไม่มีปัญหาค่อยลบออกเพื่อประหยัดค่าใช้จ่ายครับ
