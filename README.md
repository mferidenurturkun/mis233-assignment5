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

1) users tablosunda kullanıcı maillerini ve bcryptjs ile hashlenen şifreleri koydum. Sessions tablosunda user id'ler le bağlantılı olan tokenleri sakladım. Bu tokenlerde geçici tokenler aslında. Belli bir ömürleri var çünkü sürekli sürekli kullanıcıya kontrol yapmak istemeyiz sen sen misin diye ama aynı zamanda da bir süre sonra kontrol etmemiz lazım ki yarın öbür gün bir başkası ele geçirirse  rhatça görevlere bakamasın ve kendisini doğrulatmak zorunda kalsın ki güvenlik riski oluşmasın. Task tablosunda ise her görevi user_id'leriyle kullanıcıya bağladım ve status ile priority'lerini kıstım  ki adam olsunlar.                                               


2) auth'taki resgister ve login ile kimlik doğrulama sistemi kurdum. Yanlış girerlerse 401 mesajı fırlatmasını sağladım. Api'leri requireAuth'ın arkasına alıp her seferinde user id'sini kontrol etmesini sağladım. Bu sayede kimse başkasının  görevine erişeyemeyece. (403)                                                        


3) Görevlerin hepsi bir anda gelip sistemi zorlamasın diye page ve limit sistemleri koydum ki sadece istenen, ve istenen miktarda görev gelsin. Total ile toplam kaç görevim olduğu sayılıyor. İtems'de zaten görevler oluyor. Ayırca PUT ve PATCH ikisini de çalışmasını yani desteklenmesini sağladım çünkü hazır arayüz PUT kullanırken testlerim ise PATCH kullanıyor.




## API with curl (R8)


### 1. Health check (`GET /health`)
```powershell
curl.exe -s http://localhost:8000/health
```
Çıktı:
```json
{"ok":true}
```

### 2. Kayıt (`POST /auth/register`)
```powershell
'{"email":"nur@example.com","password":"password123"}' | curl.exe -s -X POST http://localhost:8000/auth/register -H "content-type: application/json" -d "@-"
```
Çıktı:
```json
{"id":1,"email":"nur@example.com"}
```

### 3. Giriş (`POST /auth/login`)
```powershell
'{"email":"nur@example.com","password":"password123"}' | curl.exe -s -X POST http://localhost:8000/auth/login -H "content-type: application/json" -d "@-"
```
Çıktı:
```json
{"token":"841e5de0-0134-4e6f-a943-a32e480a20b5"}
```

### 4. Görev oluştur (`POST /api/tasks`)
```powershell
$TOKEN = "841e5de0-0134-4e6f-a943-a32e480a20b5"
'{"title":"MIS 233 odevini tamamla","priority":"high"}' | curl.exe -s -X POST http://localhost:8000/api/tasks -H "content-type: application/json" -H "Authorization: Bearer $TOKEN" -d "@-"
```
Çıktı:
```json
{"id":1,"userId":1,"title":"MIS 233 odevini tamamla","status":"todo","priority":"high","createdAt":1795863307}
```

### 5. Görevleri listele (`GET /api/tasks`)
```powershell
curl.exe -s "http://localhost:8000/api/tasks?page=1&limit=10" -H "Authorization: Bearer $TOKEN"
```
Çıktı:
```json
{"items":[{"id":1,"userId":1,"title":"MIS 233 odevini tamamla","status":"todo","priority":"high","createdAt":1795863307}],"page":1,"limit":10,"total":1}
```

### 6. Tek görevi getir (`GET /api/tasks/1`)
```powershell
curl.exe -s http://localhost:8000/api/tasks/1 -H "Authorization: Bearer $TOKEN"
```
Çıktı:
```json
{"id":1,"userId":1,"title":"MIS 233 odevini tamamla","status":"todo","priority":"high","createdAt":1795863307}
```

### 7. Görevi güncelle (`PATCH /api/tasks/1`)
```powershell
'{"status":"done"}' | curl.exe -s -X PATCH http://localhost:8000/api/tasks/1 -H "content-type: application/json" -H "Authorization: Bearer $TOKEN" -d "@-"
```
Çıktı:
```json
{"id":1,"userId":1,"title":"MIS 233 odevini tamamla","status":"done","priority":"high","createdAt":1795863307}
```

### 8. Görevi sil (`DELETE /api/tasks/1`)
```powershell
curl.exe -s -X DELETE http://localhost:8000/api/tasks/1 -H "Authorization: Bearer $TOKEN"
```
Çıktı:
```json
{"deleted":true,"id":1}
```




## My own log (R8)


1. deno task check çalıştırdım ama fail fonksiyonunun parametre tipini yanlış çıkardığım için ikinci parametreyi bulunumadı ve hata verdi.

const fail = (c: Parameters<typeof app.get>[1] extends (c: infer C) => unknown ? C : never, status: number, message: string, issues?: unknown[]) =>
  c.json({ error: message, ...(issues ? { issues } : {}) }, status as 400);

app.get üzerinden tip türetmek yerine Hono'nun kendi Context tipini doğrudan import edip kullandım ve hata düzeldi.





2. Görev rotalarından sonra deno task check çalıştırdım. Bir görevin bana ait olup olmadığını kontrol eden fonksiyonda hata kodunun undefined gelebileceğini düşünüp kızdı. Bir de URL'den gelen id değerinin undefined olma ihtimali yüzünden tip hatası verdi.

Argument of type '403 | 404 | undefined' is not assignable to parameter of type 'ContentfulStatusCode'.`

Argument of type 'string | undefined' is not assignable to parameter of type 'string'.`

 Sonuca "ok: true" veya "ok: false" diye net bir etiket "OwnedTaskResult"  koydum ve "parseTaskId" fonksiyonunun undefined değer kabul etmesini sağladım.





3. Yanlışlıkla auth ve tasks testlerini iki defa commitledim sanırım? Aslında pek emin de değilim bir kontrol etmem lazım :(((


4. Offf evettttt hiç bir şey değiştirmemişim aslında. Neyse hayırlısı :P





5. 

PS C:\Users\mubec\Downloads\starter> curl.exe -s http://localhost:8000/health
{"ok":true}


PS C:\Users\mubec\Downloads\starter> curl.exe -s -X POST 
http://localhost:8000/auth/register -H "content-type: application/json" -d "{\"email\":\"nur@example.com\",\"password\":\"password123\"}"
{"error":"validation failed","issues":[{"expected":"string","code":"invalid_type","path":["email"],"message":"Invalid input: expected string, received undefined"},{"expected":"string","code":"invalid_type","path":["password"],"message":"Invalid input: expected string, received undefined"}]}

PS C:\Users\mubec\Downloads\starter> curl.exe -s -X POST http://localhost:8000/auth/login -H "content-type: application/json" -d "{\"email\":\"nur@example.com\",\"password\":\"password123\"}"
{"error":"validation failed","issues":[{"expected":"string","code":"invalid_type","path":["email"],"message":"Invalid input: expected string, received undefined"},{"expected":"string","code":"invalid_type","path":["password"],"message":"Invalid input: expected string, received undefined"}]}


register ve login komutlarında terminal -d "..." içindeki \" tırnak işaretlerini temizlediği için sunucuya bozuk JSON gitti; kodumuzdaki .catch(() => ({})) de bunu boş obje {} saydığı için hata verdi.





6. 

http://127.0.0.1:5173/ 

ile siteme giriş yaptım ama maalesef "müco@gmail.com" ile register olamadım. Bana "validation  failed" hatası verdi.  :( Sadece İngilizce harfler kullanmam gerekiyormuş. (ASCII) Ben de muco@gmail.com ile giriş yaptım. Şifremi de "123456789.." koydum. Bu sefer oldu neyseki :D Ayrıca curl için deneme amaçlı kullandığım "nur@example.com" maili de çalışıyordu elhamdülillah.  


7. 

Inline 'npm:', 'jsr:' or 'https:' dependency not all... deno-lint(no-import-prefix) [Ln 2, Col 44]
Add it as a dependency in a deno.json or package.json instead and reference it here via its bar...

Missing version in specifier deno-lint(no-unversioned-import) [Ln 2, Col 44]
Add a version requirement after the package name

Bonus 11 için böyle hatamsı yazılar yani problem verdi. Ben de "jsr:@std/assert" ifadesini "@std/assert" olarak değştirdimm. 


8. 

Bonus 2 için kayıt işlemine veritabanı güvenlik kilidi transaction ekledim. Ama Bonus 16 testinde veritabanını bilgisayarda dosya açmadan sadece bellekte file::memory: çalıştırdığım için, kayıt işlemi biter bitmez kütüphane bütün tabloları sıfırlıyormuş. Deno task test yapınca da şunu verdi

Bonus 16: Deno KV caches GET /api/tasks/:id and invalidates on PATCH and DELETE => ./tests/bonus15_16_test.ts:56:6

Testte bellekteki veritabanı file::memory: yerine Deno.makeTempFile ile geçici bir .db dosyası oluşturdum. Bu sayede işlem bitince tablolar silinmedi ve çalıştı.



9. 

Siteyi bizzat chrome da görmek için deno task dev çalıştırdığımda sunucu açılmadı ve şu hatayı verdi:

PS C:\Users\mubec\Downloads\starter> deno task dev
Task dev deno run -A --watch src/main.ts
Watcher Process started.
error: Uncaught (in promise) TypeError: Deno.cron is not a function
Deno.cron("cleanup-expired-sessions-and-tasks", "0 * * * *", async () => {
     ^
    at file:///C:/Users/mubec/Downloads/starter/src/main.ts:13:6

    info: Deno.cron() is an unstable API.
    hint: Run again with `--unstable-cron` flag to enable this API.
Watcher Process failed. Restarting on file change... 

Bonus 12 için eklediğim Deno.cron() özelliği Deno'da henüz unstable olduğu için izin gerekiyormuş. deno.json dosyasındaki "unstable": ["kv"] satırını "unstable": ["kv", "cron"] olarak değştirdim. Ama herhalde çok sağlam patladım diye korktum :/







## Bonuses claimed

- `Bonus 1: Migrations with Drizzle Kit` (`drizzle.config.ts`, `deno task db:generate` ve `drizzle/0000_init.sql` şema migration dosyası eklendi)
- `Bonus 2: Soft delete, restore and transactions` (`POST /auth/register` içinde transaction, `DELETE /api/tasks/:id` soft delete ve `POST /api/tasks/:id/restore` eklendi)
- `Bonus 3: N+1 query elimination` (`GET /api/me/summary` tek SQL toplama sorgusuyla eklendi)
- `Bonus 4: Database indexes and EXPLAIN` (`idx_tasks_user_deleted_status` bileşik indeksi ve `EXPLAIN QUERY PLAN` testi eklendi)
- `Bonus 5: Seed script` (`deno task seed` ile örnek kullanıcı ve görev oluşturan `src/seed.ts` eklendi)
- `Bonus 6: JWT authentication` (Web Crypto HMAC-SHA256 imzalı access token üretimi ve doğrulaması eklendi)
- `Bonus 7: Refresh tokens and revocation` (`POST /auth/refresh` token rotasyonu ve `POST /auth/logout` iptal uç noktaları eklendi)
- `Bonus 8: OpenAPI and Swagger UI` (Zod şemalarından üretilen `GET /openapi.json` ve interaktif `GET /docs` Swagger UI eklendi)
- `Bonus 9: Role-based access control` (`admin` rolü ve `GET /api/admin/tasks` uç noktası eklendi)
- `Bonus 10: Logging and request ids` (Her istek için tek satırlık JSON log, `X-Request-Id` yanıt başlığı ve hata gövdelerinde `requestId` eklendi)
- `Bonus 11: Health, readiness and configuration` (`src/config.ts` ile doğrulanmış konfigürasyon ve `GET /ready` eklendi)
- `Bonus 12: Background jobs with Deno.cron` (`src/cleanup.ts` ve `src/main.ts` içinde saatlik süresi dolmuş oturum/görev temizliği eklendi)
- `Bonus 13: Real-time updates with WebSockets` (`GET /ws` üzerinden canlı görev olayları yayınlayan WebSocket akışı eklendi)
- `Bonus 14: File attachments` (`POST/GET /api/tasks/:id/attachments` ile `multipart/form-data` dosya yükleme ve indirme eklendi)
- `Bonus 15: Rate limiting` (`POST /auth/login` için 1 dakikada 5 hatalı denemeden sonra `429` ve `Retry-After` başlığı eklendi)
- `Bonus 16: Caching with Deno KV` (`Deno.openKv()` ile `GET /api/tasks/:id` yanıtları 60 sn önbelleğe alındı ve `PATCH`/`PUT`/`DELETE` ile temizlendi)
- `Bonus 17: Containerize with Docker` (`Dockerfile` oluşturuldu)
- `Bonus 18: CI pipeline with GitHub Actions` (`.github/workflows/ci.yml` ile otomatik type-check, lint ve test hattı eklendi)
- `Bonus 19: Cloud deployment` (Deno Deploy `.github/workflows/deploy.yml` ve `fly.toml` bulut dağıtım yapılandırması eklendi)
- `Bonus 20: Git repository` (Düzenli commit geçmişi ve CI hattı ile GitHub üzerinde geliştirildi: https://github.com/mferidenurturkun/mis233-assignment5)