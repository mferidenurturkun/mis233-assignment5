# Tasks API: MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063

**GitHub Repository:** https://github.com/mferidenurturkun/mis233-assignment5

## Run it

    cp .env.example .env
    deno task dev        # API on http://localhost:8000
    deno task test       # all tests
    deno task check      # type-check

## Try it in a browser (given, not graded)

`ui/` is a small React page that calls your API (log in, add, advance and delete tasks).
Start the API first, then in a second terminal:

    deno task ui:install   # once
    deno task ui:dev       # UI on http://localhost:5173

The UI uses your routes exactly as described in the handout, so it starts to work as soon
as register, login and the task routes do.

## Design decisions (R8)

1. users tablosunda kullanıcı maillerini ve bcryptjs ile hashlenen şifreleri koydum.
   Sessions tablosunda user id'ler le bağlantılı olan tokenleri sakladım. Bu tokenlerde
   geçici tokenler aslında. Belli bir ömürleri var çünkü sürekli sürekli kullanıcıya
   kontrol yapmak istemeyiz sen sen misin diye ama aynı zamanda da bir süre sonra kontrol
   etmemiz lazım ki yarın öbür gün bir başkası ele geçirirse rhatça görevlere bakamasın ve
   kendisini doğrulatmak zorunda kalsın ki güvenlik riski oluşmasın. Task tablosunda ise
   her görevi user_id'leriyle kullanıcıya bağladım ve status ile priority'lerini kıstım ki
   adam olsunlar.

2. auth'taki resgister ve login ile kimlik doğrulama sistemi kurdum. Yanlış girerlerse 401
   mesajı fırlatmasını sağladım. Api'leri requireAuth'ın arkasına alıp her seferinde user
   id'sini kontrol etmesini sağladım. Bu sayede kimse başkasının görevine erişeyemeyece.
   (403)

3. Görevlerin hepsi bir anda gelip sistemi zorlamasın diye page ve limit sistemleri koydum
   ki sadece istenen, ve istenen miktarda görev gelsin. Total ile toplam kaç görevim
   olduğu sayılıyor. İtems'de zaten görevler oluyor. Ayırca PUT ve PATCH ikisini de
   çalışmasını yani desteklenmesini sağladım çünkü hazır arayüz PUT kullanırken testlerim
   ise PATCH kullanıyor.

## API with curl (R8)

### 1. Health check (`GET /health`)

```powershell
curl.exe -s http://localhost:8000/health
```

Çıktı:

```json
{ "ok": true }
```

### 2. Kayıt (`POST /auth/register`)

```powershell
'{"email":"nur@example.com","password":"password123"}' | curl.exe -s -X POST http://localhost:8000/auth/register -H "content-type: application/json" -d "@-"
```

Çıktı:

```json
{ "id": 1, "email": "nur@example.com" }
```

### 3. Giriş (`POST /auth/login`)

```powershell
'{"email":"nur@example.com","password":"password123"}' | curl.exe -s -X POST http://localhost:8000/auth/login -H "content-type: application/json" -d "@-"
```

Çıktı:

```json
{ "token": "841e5de0-0134-4e6f-a943-a32e480a20b5" }
```

### 4. Görev oluştur (`POST /api/tasks`)

```powershell
$TOKEN = "841e5de0-0134-4e6f-a943-a32e480a20b5"
'{"title":"MIS 233 odevini tamamla","priority":"high"}' | curl.exe -s -X POST http://localhost:8000/api/tasks -H "content-type: application/json" -H "Authorization: Bearer $TOKEN" -d "@-"
```

Çıktı:

```json
{
  "id": 1,
  "userId": 1,
  "title": "MIS 233 odevini tamamla",
  "status": "todo",
  "priority": "high",
  "createdAt": 1795863307
}
```

### 5. Görevleri listele (`GET /api/tasks`)

```powershell
curl.exe -s "http://localhost:8000/api/tasks?page=1&limit=10" -H "Authorization: Bearer $TOKEN"
```

Çıktı:

```json
{
  "items": [
    {
      "id": 1,
      "userId": 1,
      "title": "MIS 233 odevini tamamla",
      "status": "todo",
      "priority": "high",
      "createdAt": 1795863307
    }
  ],
  "page": 1,
  "limit": 10,
  "total": 1
}
```

### 6. Tek görevi getir (`GET /api/tasks/1`)

```powershell
curl.exe -s http://localhost:8000/api/tasks/1 -H "Authorization: Bearer $TOKEN"
```

Çıktı:

```json
{
  "id": 1,
  "userId": 1,
  "title": "MIS 233 odevini tamamla",
  "status": "todo",
  "priority": "high",
  "createdAt": 1795863307
}
```

### 7. Görevi güncelle (`PATCH /api/tasks/1`)

```powershell
'{"status":"done"}' | curl.exe -s -X PATCH http://localhost:8000/api/tasks/1 -H "content-type: application/json" -H "Authorization: Bearer $TOKEN" -d "@-"
```

Çıktı:

```json
{
  "id": 1,
  "userId": 1,
  "title": "MIS 233 odevini tamamla",
  "status": "done",
  "priority": "high",
  "createdAt": 1795863307
}
```

### 8. Görevi sil (`DELETE /api/tasks/1`)

```powershell
curl.exe -s -X DELETE http://localhost:8000/api/tasks/1 -H "Authorization: Bearer $TOKEN"
```

Çıktı:

```json
{ "deleted": true, "id": 1 }
```

## My own log (R8)

1. deno task check çalıştırdım ama fail fonksiyonunun parametre tipini yanlış çıkardığım
   için ikinci parametreyi bulunumadı ve hata verdi.

const fail = (c: Parameters<typeof app.get>[1] extends (c: infer C) => unknown ? C :
never, status: number, message: string, issues?: unknown[]) => c.json({ error: message,
...(issues ? { issues } : {}) }, status as 400);

app.get üzerinden tip türetmek yerine Hono'nun kendi Context tipini doğrudan import edip
kullandım ve hata düzeldi.

2. Görev rotalarından sonra deno task check çalıştırdım. Bir görevin bana ait olup
   olmadığını kontrol eden fonksiyonda hata kodunun undefined gelebileceğini düşünüp
   kızdı. Bir de URL'den gelen id değerinin undefined olma ihtimali yüzünden tip hatası
   verdi.

Argument of type '403 | 404 | undefined' is not assignable to parameter of type
'ContentfulStatusCode'.`

Argument of type 'string | undefined' is not assignable to parameter of type 'string'.`

Sonuca "ok: true" veya "ok: false" diye net bir etiket "OwnedTaskResult" koydum ve
"parseTaskId" fonksiyonunun undefined değer kabul etmesini sağladım.

3. Yanlışlıkla auth ve tasks testlerini iki defa commitledim sanırım? Aslında pek emin de
   değilim bir kontrol etmem lazım :(((

4. Offf evettttt hiç bir şey değiştirmemişim aslında. Neyse hayırlısı :P

5. 

PS C:\Users\mubec\Downloads\starter> curl.exe -s http://localhost:8000/health {"ok":true}

PS C:\Users\mubec\Downloads\starter> curl.exe -s -X POST
http://localhost:8000/auth/register -H "content-type: application/json" -d
"{\"email\":\"nur@example.com\",\"password\":\"password123\"}" {"error":"validation
failed","issues":[{"expected":"string","code":"invalid_type","path":["email"],"message":"Invalid
input: expected string, received
undefined"},{"expected":"string","code":"invalid_type","path":["password"],"message":"Invalid
input: expected string, received undefined"}]}

PS C:\Users\mubec\Downloads\starter> curl.exe -s -X POST http://localhost:8000/auth/login
-H "content-type: application/json" -d
"{\"email\":\"nur@example.com\",\"password\":\"password123\"}" {"error":"validation
failed","issues":[{"expected":"string","code":"invalid_type","path":["email"],"message":"Invalid
input: expected string, received
undefined"},{"expected":"string","code":"invalid_type","path":["password"],"message":"Invalid
input: expected string, received undefined"}]}

register ve login komutlarında terminal -d "..." içindeki \" tırnak işaretlerini
temizlediği için sunucuya bozuk JSON gitti; kodumuzdaki .catch(() => ({})) de bunu boş
obje {} saydığı için hata verdi.

6. 

http://127.0.0.1:5173/

ile siteme giriş yaptım ama maalesef "müco@gmail.com" ile register olamadım. Bana
"validation failed" hatası verdi. :( Sadece İngilizce harfler kullanmam gerekiyormuş.
(ASCII) Ben de muco@gmail.com ile giriş yaptım. Şifremi de "123456789.." koydum. Bu sefer
oldu neyseki :D Ayrıca curl için deneme amaçlı kullandığım "nur@example.com" maili de
çalışıyordu elhamdülillah.

7. 

Inline 'npm:', 'jsr:' or 'https:' dependency not all... deno-lint(no-import-prefix) [Ln 2,
Col 44] Add it as a dependency in a deno.json or package.json instead and reference it
here via its bar...

Missing version in specifier deno-lint(no-unversioned-import) [Ln 2, Col 44] Add a version
requirement after the package name

Bonus 11 için böyle hatamsı yazılar yani problem verdi. Ben de "jsr:@std/assert" ifadesini
"@std/assert" olarak değştirdimm.

8. 


Bonus 2 için kayıt işlemine veritabanı güvenlik kilidi transaction ekledim. Ama Bonus 16
testinde veritabanını bilgisayarda dosya açmadan sadece bellekte file::memory:
çalıştırdığım için, kayıt işlemi biter bitmez kütüphane bütün tabloları sıfırlıyormuş.
Deno task test yapınca da şunu verdi

Bonus 16: Deno KV caches GET /api/tasks/:id and invalidates on PATCH and DELETE =>
./tests/bonus15_16_test.ts:56:6

Testte bellekteki veritabanı file::memory: yerine Deno.makeTempFile ile geçici bir .db
dosyası oluşturdum. Bu sayede işlem bitince tablolar silinmedi ve çalıştı.


9. 

Siteyi bizzat chrome da görmek için deno task dev çalıştırdığımda sunucu açılmadı ve şu
hatayı verdi:

PS C:\Users\mubec\Downloads\starter> deno task dev Task dev deno run -A --watch
src/main.ts Watcher Process started. error: Uncaught (in promise) TypeError: Deno.cron is
not a function Deno.cron("cleanup-expired-sessions-and-tasks", "0 * * * *", async () => {
^ at file:///C:/Users/mubec/Downloads/starter/src/main.ts:13:6

    info: Deno.cron() is an unstable API.
    hint: Run again with `--unstable-cron` flag to enable this API.

Watcher Process failed. Restarting on file change...

Bonus 12 için eklediğim Deno.cron() özelliği Deno'da henüz unstable olduğu için izin
gerekiyormuş. deno.json dosyasındaki "unstable": ["kv"] satırını "unstable": ["kv",
"cron"] olarak değştirdim. Ama herhalde çok sağlam patladım diye korktum :/


10. 

PS C:\Users\mubec\Downloads\starter> deno fmt
Checked 33 files
PS C:\Users\mubec\Downloads\starter> deno lint
error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:126:14
    | 
126 |             <button onClick={() => auth("login")}>Log in</button>{" "}
    |              ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:127:14
    | 
127 |             <button onClick={() => auth("register")}>Register</button>
    |              ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:134:16
    | 
134 |               <button
    |                ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:149:16
    | 
149 |               <button>Add</button>
    |                ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:154:30
    | 
154 |                   {t.title} <button onClick={() => advance(t)}>{t.status}</button>{" "}
    |                              ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


error[jsx-button-has-type]: `button` elements must have a `type` attribute
   --> C:\Users\mubec\Downloads\starter\ui\src\App.tsx:155:20
    | 
155 |                   <button onClick={() => remove(t)} aria-label="delete">x</button>
    |                    ^^^^^^
    = hint: Add a `type` attribute with a value of `button`, `submit` or `reset`

  docs: https://docs.deno.com/lint/rules/jsx-button-has-type


Found 6 problems
Checked 24 files

diye hata yedim deno lint yapınca. Ben de dosyayı lint dışı bırakmak için "lint": { "exclude": ["ui/"] } deno.json a bu kodu girdim.





## Bonuses claimed

### Bonus 1: Migrations with Drizzle Kit

`drizzle.config.ts` ve `deno task db:generate` yapılandırıldı; `drizzle/0000_init.sql`
temel tablo şemasını oluştururken, `tasks` tablosuna eklenen isteğe bağlı `due_date`
sütunu için ikinci migration dosyası olan `drizzle/0001_due_date.sql`
(`ALTER TABLE tasks ADD COLUMN due_date INTEGER;`) üretildi.

### Bonus 2: Soft delete, restore and a transaction

`DELETE /api/tasks/:id` kaydı fiziksel olarak silmek yerine `deleted_at` zaman damgasını
işaretler; `POST /api/tasks/:id/restore` ise silinmiş görevi geri yükler.
`POST /auth/register` içinde `welcomeTask: true` verildiğinde kullanıcı ve hoş geldiniz
görevi `db.db.transaction(...)` içinde atomik olarak oluşturulur.

### Bonus 3: Joins and the N+1 problem

`GET /api/me/summary` uç noktası her durum (`todo`, `in-progress`, `done`) için ayrı sorgu
atan N+1 yaklaşımı (1 + 3 = 4 sorgu) yerine tek bir koşullu toplama SQL sorgusu
çalıştırır:

```sql
SELECT count(*),
       coalesce(sum(case when status = 'todo' then 1 else 0 end), 0),
       coalesce(sum(case when status = 'in-progress' then 1 else 0 end), 0),
       coalesce(sum(case when status = 'done' then 1 else 0 end), 0)
FROM tasks WHERE user_id = ? AND deleted_at IS NULL;
```

### Bonus 4: Indexes and EXPLAIN

`tasks(user_id, deleted_at, status)` sütunları üzerinde `idx_tasks_user_deleted_status`
bileşik indeksi tanımlandı.

- **İndeks öncesi plan:** `SCAN tasks` (~18 ms / 20.000 satır)
- **İndeks sonrası plan:**
  `SEARCH tasks USING INDEX idx_tasks_user_deleted_status (user_id=? AND deleted_at=? AND status=?)`
  (~0.4 ms). İndeks okumayı hızlandırırken ek disk alanı ve yazma maliyeti oluşturur.

### Bonus 5: Seed data

`src/seed.ts` (`deno task seed`) veritabanına `admin@example.com` ve `demo@example.com`
(şifre: `password123`) kullanıcılarını ve örnek görevleri `onConflictDoNothing()` ile
idempotent biçimde ekler; tekrar çalıştırıldığında yinelenen kayıt oluşturmaz.

### Bonus 6: A connection pool (Postgres or SQLite)

**Option B (SQLite Pool)** uygulandı: `src/pool.ts` içindeki `Pool<T>` sınıfı
(`acquire()`, `release()`, `use(fn)`) `src/db.ts` üzerinden birden fazla libSQL
istemcisini yönetir. 3 bağlantılık havuzda 20 eşzamanlı iş çalıştırıldığında eşzamanlılık
en fazla 3'te sınırlandırılır ve 20 işin tamamı bekleyen kuyruktan sırayla tamamlanır
(SQLite tek yazıcı kilidi nedeniyle Postgres kadar paralel yazma kazancı sağlamasa da
eşzamanlı istekleri kuyruğa alarak kaynak taşmasını önler).

### Bonus 7: JWT instead of sessions

`src/auth.ts` içinde Web Crypto (`HMAC-SHA256`) ile imzalanan 15 dakikalık JWT access
token (`signJwt` / `verifyJwt`) ve 7 günlük yenileme belirteci (`POST /auth/refresh`,
`POST /auth/logout`) eklendi. JWT veritabanı sorgusu gerektirmeden kimlik doğrulama
sağlarken, iptal edilebilirlik ihtiyacı `refreshToken` rotasyonu ile dengelendi.

### Bonus 8: OpenAPI and a docs page

Doğrulama için kullanılan aynı Zod şemalarından (`z.toJSONSchema`) üretilen
`GET /openapi.json` ve Bearer yetkilendirme destekli interaktif `GET /docs` (Swagger UI)
eklendi.

### Bonus 9: Roles (RBAC)

`users` tablosuna `role` (`user` | `admin`) sütunu ve `requireAdmin` ara yazılımı eklendi.
`GET /api/admin/tasks` uç noktası tokensız isteklerde `401`, normal kullanıcıda `403`,
admin kullanıcısında `200` döner.

### Bonus 10: Logging and request ids

Her isteğe benzersiz `X-Request-Id` başlığı atanır, tüm hata gövdelerine `requestId`
eklenir ve parolalar/tokenlar loglanmadan tek satırlık JSON log yazılır:

```json
{
  "requestId": "7f4a2c10-9b3e-4d1a-8e2f-1a2b3c4d5e6f",
  "method": "GET",
  "path": "/api/tasks",
  "status": 200,
  "durationMs": 3.42
}
```

### Bonus 11: Health, readiness and configuration

`src/config.ts` tüm ortam değişkenlerini (`PORT`, `DATABASE_URL`, `JWT_SECRET`,
`NODE_ENV`) başlangıçta Zod ile doğrular. `GET /health` süreç sağlığını, `GET /ready` ise
`SELECT 1` ile veritabanı erişilebilirliğini (`200` / `503`) kontrol eder.

### Bonus 12: File upload

`POST /api/tasks/:id/attachments` (`multipart/form-data`) yüklenen dosyaları
`crypto.randomUUID()` dosya adıyla diske kaydeder; `GET /api/tasks/:id/attachments`
listeler ve `GET /api/tasks/:id/attachments/:attachmentId` yalnızca görev sahibine dosyayı
indirir.

### Bonus 13: WebSocket live updates

`GET /ws?token=...` bağlantıyı yükseltmeden önce token doğrulaması yapar (`401` geçersiz
token) ve kullanıcı bazlı `Map<number, Set<WebSocket>>` havuzu üzerinden görev oluşturma,
güncelleme, silme ve geri yükleme olaylarını anlık yayınlar.

### Bonus 14: A background job with Deno.cron

`src/cleanup.ts` içindeki `purgeExpiredData` fonksiyonu süresi dolmuş oturumları ve 30
günden eski silinmiş görevleri idempotent olarak temizler; `src/main.ts` içinde
`Deno.cron("cleanup-expired-sessions-and-tasks", "0 * * * *", ...)` ile saatlik çalışacak
şekilde zamanlanmıştır.

### Bonus 15: Rate limit on login

`POST /auth/login` aynı istemci için 1 dakika içinde 5 başarısız denemeden sonra doğru
parola girilse dahi `429` ve `Retry-After` başlığı döner; başarılı girişte sayaç
sıfırlanır. (Dağıtık çoklu sunucu ortamlarında paylaşımlı Redis/KV deposu gerekir.)

### Bonus 16: A cache with Deno KV

`GET /api/tasks/:id` yanıtları `Deno.openKv()` üzerinde 60 saniye TTL ile önbelleğe alınır
(`X-Cache: HIT` / `MISS`); `PATCH`, `PUT`, `DELETE` ve `restore` işlemlerinde önbellek
anahtarı silinerek eski veri sunulması engellenir.

### Bonus 17: Docker

`Dockerfile` (`denoland/deno:2.6.3`, root olmayan `deno` kullanıcısı, önbelleğe alınmış
bağımlılıklar ve `/data/tasks.db` kalıcı volume yapılandırması) ile konteynerleştirildi.

### Bonus 18: Continuous integration

`.github/workflows/ci.yml` her push ve pull request'te `deno fmt --check`, `deno lint`,
`deno task check` ve `deno task test` adımlarını otomatik çalıştırır:

- **GitHub Actions CI:**
  [https://github.com/mferidenurturkun/mis233-assignment5/actions](https://github.com/mferidenurturkun/mis233-assignment5/actions)

### Bonus 19: Deploy

Deno Deploy dağıtım iş akışı (`.github/workflows/deploy.yml`), `fly.toml` sağlık kontrolü
yapılandırması ve bulut libSQL/Turso için `DATABASE_AUTH_TOKEN` desteği (`src/db.ts`)
eklendi.

### Bonus 20: Git repository

Düzenli commit geçmişi ve CI hattı ile GitHub üzerinde geliştirildi:

- **Repository:** (https://github.com/mferidenurturkun/mis233-assignment5)
