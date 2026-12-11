# Reservasi Handle `@imy.li`, Aktivasi VZ Mail Berbasis Opt-In & Sinkronisasi Klaim 1× Username

Rencana ini memisahkan **reservasi identitas (`@username`)** dari **aktivasi kotak masuk VZ Mail (`@imy.li`)**, sehingga setiap layanan di ekosistem VZ diaktifkan satu per satu melalui persetujuan eksplisit pengguna (opt-in) tanpa risiko penyerobotan nama pengguna atau bentrok data antara `accounts.vz.gay`, `myaccount.vz.gay`, dan `mail.vz.gay`.

## User Review & Critical Decisions

> [!IMPORTANT]
> Berikut keputusan arsitektur yang telah dikonfirmasi dari diskusi sebelumnya beserta solusi agar `accounts.vz.gay` dan `myaccount.vz.gay` tidak saling menimpa data username:

- **Keputusan 1 — Reservasi Handle Permanen + Aktivasi `@imy.li` Berbasis Opt-In Ganda**:
  Saat pengguna membuat Akun VZ, bagian sebelum `@` (`username`) langsung dikunci/di-reserve secara global agar tidak bisa diambil orang lain di layanan VZ mana pun. Namun kotak masuk `@imy.li` **tidak langsung diaktifkan otomatis** kecuali pengguna mencentang opsi persetujuan opt-in pada tahap pembuatan akun manual, atau mengaktifkannya belakangan saat membuka VZ Mail (`mail.vz.gay`) / dasbor Akun VZ.
- **Keputusan 2 — Service Binding `VZMAIL` Bersifat Opsional & Hanya Dipanggil Saat Opt-In**:
  Panggilan ke Worker `VZMAIL` dihapus dari pembuatan akun otomatis (terutama saat pendaftaran lewat Social Login), dan binding `VZMAIL` dijadikan opsional (dinonaktifkan sementara di konfigurasi sampai migrasi VZ Mail selesai) sehingga deploy Akun VZ tidak gagal walau Worker VZ Mail belum dimigrasi.
- **Keputusan 3 — Solusi Anti-Bentrok Klaim 1× Username Antara `accounts.vz.gay` dan `myaccount.vz.gay`**:
  Agar nama pengguna yang diubah 1× di `myaccount.vz.gay` tidak tertimpa kembali oleh klaim OIDC lama saat login berikutnya, database utama Akun VZ menjadi sumber kebenaran tunggal (*single source of truth*) untuk `username`, status `one_time_username_eligible`, dan daftar `retired_usernames` (tombstone anti-reuse). Dasbor `myaccount.vz.gay` cukup memanggil RPC internal klaim username ke Akun VZ sehingga kedua database tersinkronisasi penuh.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. Mengunci `username` (dan jatah alamat `username@imy.li`) sejak detik pertama akun dibuat, sekaligus mencatat apakah kotak masuk VZ Mail sudah diaktifkan (`vz_mail_activated`) atau masih berstatus *reserved* (belum opt-in).
  2. Menambahkan kotak centang opt-in opsional beserta persetujuan Ketentuan & Kebijakan Privasi pada langkah pemilihan nama pengguna saat pendaftaran manual, serta tombol aktivasi opt-in bagi pengguna yang belum mengaktifkan `@imy.li`.
  3. Menyediakan mekanisme klaim 1× ganti username (khusus akun Social Login yang otomatis mendapat akhiran angka atau akun yang belum memakai hak klaim 1×) lengkap dengan pencatatan permanen nama pengguna lama ke tabel tombstone (`retired_usernames`) agar tidak pernah bisa didaftarkan ulang oleh pengguna lain.
- **Target Audience / Persona**:
  Pengguna ekosistem VZ yang mendaftar secara manual maupun lewat 13 penyedia Social Login + jembatan akun lama, yang ingin memilih sendiri kapan layanan VZ Mail diaktifkan dan ingin menyesuaikan handle otomatis hasil Social Login sebelum digunakan sebagai email `@imy.li`.
- **Key Value**:
  Menghormati privasi & persetujuan pengguna per layanan (opt-in 1 per 1), mencegah pembuatan kotak masuk `@imy.li` dengan nama acak yang belum disetujui pengguna Social Login, dan menjamin konsistensi identitas di seluruh 64 layanan ekosistem VZ.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Alur Pendaftaran Manual (Langkah Pemilihan Nama Pengguna)**:
     - Pengguna memilih saran nama pengguna atau mengetik nama pengguna sendiri; sistem langsung mengecek ketersediaan terhadap tabel pengguna aktif **dan** tabel nama pengguna yang sudah dipensiunkan (`retired_usernames`).
     - Di bawah pratinjau `@username` / `username@imy.li`, tampil kartu/kotak centang opt-in yang bersih: *"Aktifkan kotak masuk VZ Mail (`username@imy.li`) sekarang dan setujui Persyaratan Layanan serta Kebijakan Privasi"* (opsional, tidak wajib dicentang untuk lanjut membuat Akun VZ).
     - Jika dicentang, kotak masuk `@imy.li` langsung berstatus aktif saat pendaftaran selesai; jika tidak dicentang, handle `@username` tetap resmi di-reserve untuk pengguna tersebut dengan status *"Belum diaktifkan (Opt-in di VZ Mail)"*.
  2. **Alur Masuk / Daftar lewat Social Login**:
     - Pengguna langsung mendapatkan Hard ID permanen (`vzu_...`) dan handle otomatis yang di-reserve (misalnya `nabhan4821`), dengan status `vz_mail_activated = false` dan `one_time_username_eligible = true`.
     - Sistem **tidak** memicu pembuatan kotak masuk `@imy.li` di belakang layar sebelum pengguna menyetujui handle-nya.
  3. **Alur Ringkasan Akun & Klaim 1× / Aktivasi Opt-In**:
     - Pada tampilan ringkasan Akun VZ, baris VZ Mail menampilkan status nyata: apakah kotak masuk `username@imy.li` sudah **Aktif** atau **Di-reserve (belum diaktifkan)** beserta dialog persetujuan opt-in jika pengguna ingin mengaktifkannya, serta informasi jika akun masih memiliki hak 1× ganti username sebelum mengaktifkan email.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Google Identity Split-Card Architecture — bersih, tenang, dan berfokus pada kejelasan langkah tanpa elemen dekoratif berlebihan.
  - *Color Palette & Mood*: Kanvas netral `#F0F4F9` (60%), permukaan kartu putih `#FFFFFF` dengan garis batas halus `#E0E2E0` (30%), dan aksen utama biru `#0B57D0` beserta indikator status hijau `#146C2E` untuk ketersediaan handle (10%).
  - *Typography & Hierarchy*: `Outfit` untuk judul langkah, `Plus Jakarta Sans` untuk teks formulir dan penjelasan persetujuan opt-in, serta `JetBrains Mono` (`tabular-nums`) untuk kode OTP, kata pemulihan, dan pratinjau handle.
  - *Component Styling & Layout*: Mengikuti disiplin *single-elevation card* dengan pemisah garis 1px (`divide-y divide-[#E0E2E0]`) dan metadata teks tanpa bingkai pil (*zero-pill metadata* dengan pemisah `·`).
- **Interactive Feedback & Motion**:
  Pengecekan ketersediaan username berlangsung secara *debounced* (240ms) dengan umpan balik teks langsung jika nama pengguna sudah dipakai atau pernah dipensiunkan (`SLUG_RETIRED`), serta transisi dialog persetujuan opt-in di bawah 200ms.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Memisahkan Reservasi Handle (`username`) dari Aktivasi Layanan (`vz_mail_activated`)**
  - *Chosen Approach*: Menyimpan `username` dan `vz_mail` sebagai kolom unik wajib di tabel `users`, ditambah kolom status `vz_mail_activated` (`0` atau `1`) dan `vz_mail_activated_at`.
  - *Why*: Menjamin tidak ada pengguna lain yang bisa menyerobot bagian sebelum `@` meskipun pengguna pertama belum pernah membuka VZ Mail, sekaligus mematuhi prinsip aktivasi layanan 1 per 1.
  - *Alternatives Considered*: Mengosongkan kolom `vz_mail` menjadi `NULL` saat belum opt-in ditolak karena berisiko menimbulkan celah tabrakan alamat dan menyulitkan resolusi identitas di layanan ekosistem lain.
- **Decision 2 — Sumber Kebenaran Tunggal Klaim 1× Username & Tombstone di Database Identitas Utama**
  - *Chosen Approach*: Menambahkan kolom `one_time_username_eligible`, `one_time_username_claimed_at`, serta tabel `retired_usernames` langsung di database Akun VZ, lengkap dengan endpoint RPC internal untuk `myaccount.vz.gay` dan `mail.vz.gay`.
  - *Why*: Saat pengguna login ke layanan mana pun lewat OIDC, klaim `preferred_username` dan `vz_mail` diterbitkan oleh Akun VZ. Jika perubahan username 1× hanya disimpan di database dasbor, login OIDC berikutnya akan menimpa ulang username di dasbor kembali ke nilai lama. Dengan memusatkan mutasi lewat RPC internal Akun VZ, kedua database selalu sinkron 100%.
  - *Alternatives Considered*: Menyimpan status klaim hanya di database `vzdashboard-db` ditolak karena tidak memblokir pendaftaran ulang username lama di halaman registrasi `accounts.vz.gay`.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                       Antarmuka Akun VZ (accounts.vz.gay)                    │
│  ┌──────────────────────────────┐        ┌────────────────────────────────┐  │
│  │  Wizard Pendaftaran Manual   │        │   Ringkasan Akun & Persetujuan │  │
│  │  - Cek username + tombstone  │        │   - Status @imy.li (Reserved / │  │
│  │  - Centang Opt-In VZ Mail    │        │     Aktif) + Modal Opt-In      │  │
│  └──────────────┬───────────────┘        └───────────────┬────────────────┘  │
└─────────────────┼────────────────────────────────────────┼───────────────────┘
                  │                                        │
                  ▼                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                  Worker & Mesin OIDC Akun VZ (vzaccounts)                    │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Endpoint Publik & OIDC                                                 │  │
│  │ - GET  /api/auth/username/check (Cek tabel users + retired_usernames)  │  │
│  │ - POST /api/auth/register/complete (Simpan status opt-in @imy.li)      │  │
│  │ - POST /api/account/vzmail/activate (Opt-in eksplisit @imy.li)         │  │
│  │ - GET  /oauth/userinfo (Kirim vz_mail, vz_mail_activated, eligibility) │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Endpoint RPC Service Binding Internal (X-VZ-Internal-Secret)           │  │
│  │ - POST /internal/v1/security/overview (Data keamanan + status klaim)   │  │
│  │ - POST /internal/v1/username/claim    (Klaim 1x + catat tombstone)     │  │
│  │ - POST /internal/v1/mail/activate     (Opt-in @imy.li dari VZ Mail)    │  │
│  └──────────────┬────────────────────────────────────────┬────────────────┘  │
└─────────────────┼────────────────────────────────────────┼───────────────────┘
                  │                                        │
                  ▼                                        ▼
┌─────────────────────────────────────┐  ┌─────────────────────────────────────┐
│   Cloudflare D1 (vzaccounts-db)     │  │   Service Binding Opsional (VZMAIL) │
│ - Tabel users:                      │  │ - Hanya dipanggil saat pengguna     │
│   * vz_mail_activated (0/1)         │  │   benar-benar menyetujui opt-in     │
│   * one_time_username_eligible (0/1)│  │ - Dinonaktifkan sementara di config │
│ - Tabel retired_usernames:          │  │   sampai Worker vzmail selesai      │
│   * username (PK), user_id,         │  │   dimigrasi                         │
│     replaced_by_username, reason    │  │                                     │
└─────────────────────────────────────┘  └─────────────────────────────────────┘
```

- **Data Model & State**:
  - **Perluasan Tabel `users`**:
    - `vz_mail_activated INTEGER NOT NULL DEFAULT 0` (bernilai `1` hanya jika pengguna mencentang persetujuan opt-in saat daftar manual atau mengaktifkan VZ Mail kemudian).
    - `vz_mail_activated_at TEXT DEFAULT NULL` (waktu persetujuan opt-in `@imy.li`).
    - `one_time_username_eligible INTEGER NOT NULL DEFAULT 0` (otomatis bernilai `1` untuk akun baru dari Social Login yang mendapat username otomatis, atau akun manual yang belum mengaktifkan `@imy.li`).
    - `one_time_username_claimed_at TEXT DEFAULT NULL`.
  - **Tabel Baru `retired_usernames` (Anti-Reuse Tombstone)**:
    - `username TEXT PRIMARY KEY COLLATE NOCASE`
    - `user_id TEXT NOT NULL`
    - `replaced_by_username TEXT DEFAULT NULL`
    - `reason TEXT NOT NULL DEFAULT 'username_claimed'` (`'username_claimed'` | `'deleted'`)
    - `retired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Interactive Component & State Mapping**:
  - **Validasi & Pengecekan Handle**: Saat pengguna mengetik calon username di langkah pendaftaran maupun saat klaim 1× username, server memeriksa daftar kata terlarang (`RESERVED_USERNAMES`), tabel `users`, dan tabel `retired_usernames`. Jika terdeteksi di `retired_usernames`, kembalikan kode `SLUG_RETIRED` dengan pesan bahasa manusia bahwa nama pengguna tersebut sudah dipensiunkan secara permanen dan tidak dapat digunakan lagi.
  - **Kotak Centang Opt-In VZ Mail di Langkah 4 Pendaftaran**: Menyimpan state `activateVzMail` (default `false` agar murni opt-in) disertai tautan ke dialog Persyaratan (`https://vz.gay/legal/terms`) dan Privasi (`https://vz.gay/legal/privacy`). Jika `activateVzMail === true`, penyelesaian registrasi menandai `vz_mail_activated = 1` dan memanggil `VZMAIL` jika binding tersedia.
  - **Modal Aktivasi Opt-In `@imy.li` di Ringkasan Akun**: Jika `user.vzMailActivated === false`, baris VZ Mail di ringkasan akun menampilkan keterangan bahwa alamat `username@imy.li` telah di-reserve untuk pengguna dan menyediakan tombol aktivasi opt-in dengan centang persetujuan sebelum membuka `mail.vz.gay`.
  - **Sinkronisasi RPC Internal dengan `myaccount.vz.gay` & `mail.vz.gay`**:
    - `POST /internal/v1/username/claim`: Memverifikasi bahwa `one_time_username_eligible === 1`, memvalidasi username baru terhadap `users` dan `retired_usernames`, menyimpan username lama ke `retired_usernames`, memperbarui `username` dan `vz_mail` di tabel `users`, mengunci `one_time_username_eligible = 0`, dan mengembalikan profil terbaru beserta daftar `retiredUsernames` ke `vzdashboard`.
    - `POST /internal/v1/mail/activate`: Dipanggil oleh `mail.vz.gay` (atau `myaccount.vz.gay`) ketika pengguna mencentang persetujuan opt-in pertama kali di VZ Mail untuk mengubah `vz_mail_activated = 1` di pusat identitas.
- **Verified Security Safeguards**:
  - Seluruh query pengecekan username, penyimpanan tombstone `retired_usernames`, dan pembaruan status opt-in menggunakan *prepared statements* berparameter penuh untuk mencegah injeksi SQL.
  - Endpoint RPC internal (`/internal/v1/username/claim` dan `/internal/v1/mail/activate`) memverifikasi header `X-VZ-Internal-Secret` / `X-VZ-Service-Secret` secara *constant-time* terhadap secret server `INTERNAL_RPC_SECRET`.
  - Endpoint aktivasi sesi publik memverifikasi sesi pengguna yang sah dan header *same-origin* sebelum mengizinkan perubahan status opt-in `@imy.li`.
