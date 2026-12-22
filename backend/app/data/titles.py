"""The yearly title catalogue: one title per membership year, and never the same twice.

A hundred and fifty years is the whole ladder. The list is data, not logic: year one is
the first line, year two the second, and so on, so the order here is the order people
climb. Titles are written once, in Arabic and in English, and both travel to the client.
"""

from __future__ import annotations

from dataclasses import dataclass

TITLE_YEARS = 150


@dataclass(frozen=True)
class Title:
    year: int
    key: str
    ar: str
    en: str


# year | key | arabic | english
_CATALOGUE = """
1|newcomer|الوافد الجديد|Newcomer
2|explorer|المستكشف|Explorer
3|wanderer|الرحّالة|Wanderer
4|listener|المُصغي|Listener
5|storyteller|الحكواتي|Storyteller
6|gatherer|جامع الأصدقاء|Gatherer
7|builder|البنّاء|Builder
8|spark|الشرارة|Spark
9|bridge|الجسر|Bridge
10|keeper|الحافظ|Keeper
11|neighbour|الجار الطيّب|Good Neighbour
12|host|المُضيف|Host
13|chronicler|المؤرّخ|Chronicler
14|craftsman|الصانع|Craftsman
15|gardener|البستاني|Gardener
16|lighthouse|المنارة|Lighthouse
17|messenger|الرسول|Messenger
18|archivist|أمين الأرشيف|Archivist
19|cartographer|رسّام الخرائط|Cartographer
20|weaver|الحائك|Weaver
21|voice|الصوت|Voice
22|compass|البوصلة|Compass
23|harvester|الحصّاد|Harvester
24|scholar|الدارس|Scholar
25|pathfinder|دالّ الطريق|Pathfinder
26|anchor|المِرساة|Anchor
27|flame|اللهب|Flame
28|shepherd|الراعي|Shepherd
29|scribe|الناسخ|Scribe
30|artisan|الحرفي|Artisan
31|navigator|الملّاح|Navigator
32|wellspring|النبع|Wellspring
33|tower|البرج|Tower
34|mason|بنّاء الحجر|Mason
35|envoy|المبعوث|Envoy
36|drummer|الطبال|Drummer
37|poet|الشاعر|Poet
38|falconer|مروّض الصقر|Falconer
39|orchard|صاحب البستان|Orchard Keeper
40|teacher|المعلّم|Teacher
41|witness|الشاهد|Witness
42|builder-of-roads|فاتح الطرق|Road Builder
43|harbour|الميناء|Harbour
44|elder|الشيخ|Elder
45|beacon|الشعلة الهادية|Beacon
46|scholar-of-letters|عالم الحروف|Scholar of Letters
47|story-keeper|حافظ الحكايات|Story Keeper
48|guide|المرشد|Guide
49|peacemaker|صانع السلام|Peacemaker
50|half-century|نصف قرن|Half Century
51|root|الجذر|Root
52|shield|الدرع|Shield
53|patron|الراعي الكريم|Patron
54|astronomer|المنجّم|Astronomer
55|goldsmith|صائغ الذهب|Goldsmith
56|diver|الغوّاص|Diver
57|calligrapher|الخطّاط|Calligrapher
58|builder-of-gardens|مُعمّر الحدائق|Garden Maker
59|guardian|الحارس|Guardian
60|sage|الحكيم|Sage
61|caravan-leader|قائد القافلة|Caravan Leader
62|potter|الفخّاري|Potter
63|chronicler-of-days|مؤرّخ الأيام|Chronicler of Days
64|hunter-of-dawn|صيّاد الفجر|Dawn Hunter
65|minstrel|العازف|Minstrel
66|surveyor|المسّاح|Surveyor
67|orator|الخطيب|Orator
68|keeper-of-keys|حامل المفاتيح|Keeper of Keys
69|north-star|نجم الشمال|North Star
70|oak|البلوط|Oak
71|harvest-lord|سيد الحصاد|Lord of the Harvest
72|architect|المعماري|Architect
73|tide-reader|قارئ المدّ|Tide Reader
74|bell-ringer|داقّ الجرس|Bell Ringer
75|three-quarters|ثلاثة أرباع قرن|Three Quarters
76|lantern|الفانوس|Lantern
77|stone-setter|راصف الحجر|Stone Setter
78|herald|المنادي|Herald
79|fountain|النافورة|Fountain
80|keeper-of-records|أمين السجلات|Keeper of Records
81|dawn-watcher|راقب الفجر|Dawn Watcher
82|wind-reader|قارئ الريح|Wind Reader
83|silversmith|صائغ الفضة|Silversmith
84|ambassador|السفير|Ambassador
85|keeper-of-flame|حارس اللهب|Keeper of the Flame
86|mountain|الجبل|Mountain
87|well-digger|حافر البئر|Well Digger
88|seafarer|البحّار|Seafarer
89|elder-of-the-square|شيخ الساحة|Elder of the Square
90|column|العمود|Column
91|first-among-peers|أول الأقران|First Among Peers
92|keeper-of-songs|حافظ الأغاني|Keeper of Songs
93|star-chart|خريطة النجوم|Star Chart
94|bridge-of-years|جسر السنين|Bridge of Years
95|patriarch|شيخ المشايخ|Patriarch
96|founder|المؤسس|Founder
97|keeper-of-the-gate|حارس البوابة|Keeper of the Gate
98|crown-of-thorns|تاج الشوك|Crown of Thorns
99|centurion|قائد المئة|Centurion
100|century|قرن كامل|A Full Century
101|immortal-thread|الخيط الخالد|Immortal Thread
102|old-oak|البلوط العتيق|Ancient Oak
103|keeper-of-time|حافظ الزمن|Keeper of Time
104|deep-root|الجذر العميق|Deep Root
105|great-elder|الشيخ الأكبر|Great Elder
106|hundred-and-six|مئة وستة|One Hundred and Six
107|keeper-of-the-hill|حارس التل|Keeper of the Hill
108|long-shadow|الظل الطويل|Long Shadow
109|evergreen|الدائم الخضرة|Evergreen
110|keeper-of-names|حافظ الأسماء|Keeper of Names
111|pillar|الركيزة|Pillar
112|moon-watcher|راقب القمر|Moon Watcher
113|keeper-of-the-library|أمين المكتبة|Keeper of the Library
114|sun-dial|المزولة|Sun Dial
115|keeper-of-the-hearth|حارس الموقد|Keeper of the Hearth
116|fifty-and-sixty|مئة وستة عشر|One Hundred and Sixteen
117|silent-river|النهر الصامت|Silent River
118|keeper-of-the-valley|حارس الوادي|Keeper of the Valley
119|grand-archivist|كبير الأمناء|Grand Archivist
120|keeper-of-the-year|حافظ العام|Keeper of the Year
121|ancient-wall|السور العتيق|Ancient Wall
122|keeper-of-the-light|حارس الضوء|Keeper of the Light
123|long-road|الطريق الطويل|The Long Road
124|keeper-of-the-well|حارس البئر|Keeper of the Well
125|silver-century|القرن الفضي|Silver Century
126|keeper-of-the-song|حافظ النشيد|Keeper of the Song
127|old-map|الخريطة القديمة|The Old Map
128|keeper-of-the-dawn|حارس الفجر|Keeper of the Dawn
129|great-column|العمود الأعظم|Great Column
130|keeper-of-the-story|حافظ الحكاية|Keeper of the Story
131|last-lantern|آخر فانوس|The Last Lantern
132|keeper-of-the-road|حارس الطريق|Keeper of the Road
133|deep-well|البئر العميقة|The Deep Well
134|keeper-of-the-garden|حارس الحديقة|Keeper of the Garden
135|old-compass|البوصلة القديمة|The Old Compass
136|keeper-of-the-ember|حارس الجمرة|Keeper of the Ember
137|first-stone|الحجر الأول|The First Stone
138|keeper-of-the-morning|حارس الصباح|Keeper of the Morning
139|long-memory|الذاكرة الطويلة|The Long Memory
140|keeper-of-the-years|حافظ السنين|Keeper of the Years
141|ancient-harbour|الميناء العتيق|The Ancient Harbour
142|keeper-of-the-tide|حارس المدّ|Keeper of the Tide
143|last-bridge|الجسر الأخير|The Last Bridge
144|keeper-of-the-gate-of-years|حارس بوابة السنين|Keeper of the Gate of Years
145|golden-century|القرن الذهبي|Golden Century
146|keeper-of-the-last-light|حارس الضوء الأخير|Keeper of the Last Light
147|eternal-oak|البلوط الأبدي|The Eternal Oak
148|keeper-of-all-stories|حافظ الحكايات كلها|Keeper of All Stories
149|the-unchanging|الذي لا يتغيّر|The Unchanging
150|the-last-title|اللقب الأخير|The Last Title
"""


def _load() -> tuple[Title, ...]:
    titles: list[Title] = []
    for line in _CATALOGUE.strip().splitlines():
        year, key, ar, en = line.split("|")
        titles.append(Title(year=int(year), key=key, ar=ar, en=en))
    return tuple(titles)


TITLES: tuple[Title, ...] = _load()

assert len(TITLES) == TITLE_YEARS, f"the catalogue must hold exactly {TITLE_YEARS} titles"
assert [title.year for title in TITLES] == list(range(1, TITLE_YEARS + 1)), "years must run 1..150"
assert len({title.key for title in TITLES}) == TITLE_YEARS, "every title key must be unique"


def title_for_year(year: int) -> Title | None:
    """The title that belongs to one membership year, or None past the ladder's end."""
    if year < 1 or year > TITLE_YEARS:
        return None
    return TITLES[year - 1]
