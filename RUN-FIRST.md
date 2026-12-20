# أول تشغيل لـ Bsocial

من جهاز فاضي لحد منصة شغالة: الباك اند، الفرونت، قاعدة البيانات، حساب صاحب المنصة، والميزات اللي اتضافت.

الملف ده للـ main الحالي (`2345a1f`). الميزات اللي لسه على فروع مش متدمجة متكتوب عليها كده في آخر الملف.

---

## ١. المتطلبات

| الحاجة | الإصدار | ملاحظة |
| --- | --- | --- |
| Python | 3.10 أو أحدث (الصور الرسمية على 3.12) | الباك اند |
| Node.js | 22 | الفرونت |
| PostgreSQL | 16 | في Docker أو على الجهاز |
| Docker + Compose | أي إصدار حديث | اختياري، أسهل طريقة للتشغيل الكامل |
| bash | 4+ | سكربت التشغيل |

الفرونت محتاج `npm`، والباك اند محتاج `pip`. مفيش أي حاجة تانية.

---

## ٢. التشغيل السريع (Docker)

```bash
git clone https://github.com/burnmywallet/bsocial.git
cd bsocial
./run-first.sh
```

السكربت بيسأل على العنوان والإعدادات، بيكتبهم في `.env` (مش بيتعمل commit)، وبعدها بيشغّل الستاك. لو عايز تشوف هو هيعمل إيه من غير ما يغيّر حاجة:

```bash
./run-first.sh --check
```

بعد ما يخلص، الموقع على `http://localhost:8080`.

---

## ٣. التشغيل اليدوي (بدون Docker)

### أ. قاعدة البيانات

```bash
createdb bsocial
```

### ب. الباك اند

```bash
cd backend
python -m venv ../.venv
../.venv/bin/pip install -e '.[dev]'                # التبعيات + أدوات الاختبار واللينت
cp ../.env.example ../.env                        # عدّل القيم، خصوصًا SECRET_KEY و DATABASE_URL
export $(grep -v '^#' ../.env | xargs)
../.venv/bin/alembic upgrade head
../.venv/bin/uvicorn app.main:app --reload --port 8000
```

الـ API على `http://localhost:8000`، والتوثيق التفاعلي على `/docs`.

### ج. الفرونت

```bash
cd frontend
npm ci
npm run dev
```

الموقع على `http://localhost:5173`، وطلبات `/api` بتتحوّل للباك اند على 8000.

### د. ترتيب الميجريشنز

مفيش ترتيب يدوي: `alembic upgrade head` بيمشي على السلسلة كلها بالترتيب المسجّل في `backend/alembic/versions/`. الأوامر المفيدة:

```bash
cd backend
../.venv/bin/alembic current        # إحنا فين
../.venv/bin/alembic history        # السلسلة
../.venv/bin/alembic upgrade head   # أحدث إصدار
../.venv/bin/alembic downgrade -1   # خطوة لورا (كل ميجريشن فيه ملاحظة عن أثره)
```

---

## ٤. إعدادات البيئة

كل المفاتيح في `.env.example` مع تعليق على كل واحد. الأهم:

| المفتاح | إجباري | معناه |
| --- | --- | --- |
| `SECRET_KEY` | ✅ | توقيع التوكنات. ولّده بـ `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `DATABASE_URL` | ✅ | اتصال PostgreSQL بصيغة `postgresql+psycopg://user:pass@host:5432/db` |
| `ENVIRONMENT` | ✅ | `development` / `test` / `production` |
| `PUBLIC_BASE_URL` | ✅ | عنوان الفرونت، بيتحط في لينكات التحقق وإعادة كلمة السر |
| `APP_BASE_URL` | ✅ | العنوان اللي الناس بتستخدمه فعلًا، وبيتبني منه callback فيسبوك |
| `CORS_ORIGINS` | ✅ | الأصول المسموحة، مفصولة بفواصل |
| `TRUSTED_HOSTS` | إنتاج | أسماء الهوست المقبولة؛ لازم تتحدد لو السيرفر بيتفتح بعنوان شبكة |
| `ACCESS_TOKEN_TTL_MINUTES` / `REFRESH_TOKEN_TTL_DAYS` | ❌ | 15 دقيقة و30 يوم افتراضيًا |
| `RATE_LIMIT_*` | ❌ | حدود الدخول والتسجيل والطلبات |
| `MEDIA_ROOT` / `MEDIA_MAX_UPLOAD_MB` | ❌ | مكان الميديا وحد الرفع |
| `EMAIL_BACKEND` | ❌ | `console` بيكتب الميل في اللوج وجدول `email_outbox` |
| `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` | ❌ | فاضيين = زرار فيسبوك مش بيظهر |

مفيش أي سر في الريبو: `.env` متجاهَل، و`.env.example` فيه أسماء المفاتيح بس.

---

## ٥. أول حساب لصاحب المنصة

الأدوار في المنصة أربعة: `user` و`moderator` و`admin` و`super_admin`.

```bash
# مع Docker
docker compose exec api python -m app.cli create-admin --email you@example.com --username you

# من غير Docker
cd backend && ../.venv/bin/python -m app.cli create-admin --email you@example.com --username you
```

السكربت بيسأل على كلمة السر بدل ما تاخدها من سطر الأوامر، فمش بتتسجل في تاريخ الشل.

بعد كده:

```bash
# ترقية حساب موجود لدور admin
python -m app.cli create-admin ...        # أو:
python -m app.cli promote some_username

# حذف الستوريز المنتهية
python -m app.cli purge-stories
```

`super_admin` لسه على فرع `feat/admin-console` (شوف آخر الملف)، وبيتحدد من قاعدة البيانات أو من اللوحة لما تتدمج.

---

## ٦. بيانات تجريبية

```bash
# من جذر الريبو، بعد ما الستاك يبقى شغال
.venv/bin/python scripts/seed_demo.py --base-url http://localhost:8080 --count 50 --posts 30 --backdate --days 56
```

بيعمل حسابات وبوستات وتفاعل حقيقي عن طريق الـ API نفسه (مش كتابة مباشرة في الداتابيز). كلمة سر الحسابات التجريبية بتتحدد بـ `--password`، ولو ماحددهاش بيستخدم القيمة الافتراضية في السكربت.

---

## ٧. الميزات اللي اتضافت (على فروعها)

كل واحدة بسطر: إيه هي وإزاي تتجرب.

- **الألقاب السنوية** (`feat/yearly-titles`): كل سنة عضوية بتضيف لقب من كتالوج 150 لقب، واحد لكل سنة، ومفيش لقب بيتكرر لنفس الشخص. جرّبها من البروفايل (اللقب الحالي + سلسلة الألقاب) أو من `GET /api/v1/me/titles`.
- **الريبوست** (`feat/reposts`): بوست من حد تاني بيتحط على بروفايلك بترتيبه الزمني ومكتوب مين عمله، ولو الأصل اتحذف بيفضل كارت «تم مسح المحتوى». جرّبها من زرار الريبوست في أي كارت.
- **تفضيلات المستخدم** (`feat/user-preferences`): الشكل والثيم واللغة والكثافة متخزنين على الحساب مش في المتصفح. جرّبها من `GET`/`PATCH /api/v1/me/preferences`.
- **لوحة الأدمن والتريند** (`feat/admin-console`): دور `super_admin`، ووزن تريند (رفع/تخفيض) لأي بوست أو هاشتاج أو حساب بيأثر على فيد الاستكشاف. جرّبها من `POST /api/v1/admin/trend` بحساب `super_admin`.
- **قائمة الكلمات الممنوعة** (`feat/admin-console`): كلمات بتتصرف بـ block/warn/review على البوستات والكومنتات، بمطابقة بتفهم التشكيل والهمزات وحدود الكلمة. جرّبها من `POST /api/v1/admin/banned-words` و`POST /api/v1/admin/banned-words/check`.
- **طبقة الكور والموديلز** (`feat/core-models`): عميل API وجلسة وأخطاء وموديلات للكيانات تحت الشاشات. مش ميزة بتتشاف، لكنها الأساس اللي الشاشات بتستخدمه.

---

## ٨. الاختبارات

### الباك اند

```bash
cd backend
pytest                     # السويت كامل على PostgreSQL حقيقي
pytest tests/test_auth.py  # ملف واحد
ruff check app tests       # اللينت
```

`tests/conftest.py` بيشغّل PostgreSQL مدمج في مجلد مؤقت (`BSOCIAL_PG_DIR`، افتراضيًا `/tmp/bsocial-pg`) وبيعمل قاعدة جديدة لكل تشغيل، فمش محتاج داتابيز جاهزة. السويت بياخد حوالي دقيقتين ونص، ولو الجهاز بطيء قسّمه على ملفات.

### الفرونت

```bash
cd frontend
npm test              # vitest
npx tsc --noEmit      # الأنواع
npm run build         # البناء
npm run check:bundle  # ميزانية الحجم
```

### الاختبارات الكاملة على ستاك حقيقي

```bash
cd frontend
E2E_BASE_URL=http://localhost:8080 npx playwright test
```

محتاجة ستاك شغال (Docker أو يدوي) و`npx playwright install chromium` مرة واحدة.

---

## ٩. حالة الفروع

`main` عند `2345a1f`، وكل الفروع دي متفرعة منه و**لسه مش متدمجة**:

| الفرع | آخر كوميت | فيه إيه |
| --- | --- | --- |
| `main` | `2345a1f` | الأساس + كل اللي اتدمج واتختبر على CI |
| `feat/core-models` | `4471fc1` | طبقة core و models تحت الشاشات |
| `feat/yearly-titles` | `906c335` | الألقاب السنوية |
| `feat/reposts` | `e003312` | الريبوست + كارت المحتوى الممسوح |
| `feat/user-preferences` | `91e338f` | تفضيلات العرض على الحساب |
| `feat/admin-console` | `ba187a1` | دور super_admin + التريند + قائمة الكلمات الممنوعة (أول شرائح اللوحة) |
| `ui/app-look` | `9b92348` | شكل تطبيق أندرويد/iOS |

كل فرع بيتبني لوحده، لكن ترتيب الدمج مهم: الميجريشنز في الفروع متفرعة من نفس نقطة `main`، فأول فرعين بيتدمجوا لازم يتعمل لهم rebase على التاني قبل الدمج.

CI على `main` بيشغّل تلات وظايف: الباك اند على PostgreSQL 16، الفرونت على Node 22، وستاك Compose كامل بالـ e2e.

---

## ١٠. لو محتاج تفاصيل أعمق

- `docs/تشغيل-المنصة-خطوة-بخطوة.md` — دليل التشغيل بالتفصيل، خطوة بخطوة.
- `docs/DEPLOYMENT.md` — النشر على سيرفر.
- `docs/LOCAL-UBUNTU.md` — تجهيز جهاز أوبنتو من الصفر.
- `docs/ARCHITECTURE.md` و`docs/DATABASE.md` — شكل النظام وقاعدة البيانات.
