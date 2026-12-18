import { DEFAULT_PRIZES } from '../shared/prizes.js';
// Default site settings. Admins change these from Staff → Settings.

const RULES_EN = `# General
- This is a community tournament for Delta Force in **Detonation (5v5)** mode.
- By registering, every player agrees to these rules. Organisers have the final say on anything not covered here.

# Teams & rosters
- A roster has 5 starters and up to 2 substitutes. Only registered players may play.
- Roster changes after check-in need approval from a moderator.
- One player per team is the captain. The captain reports problems and speaks for the team.

# Match format
- Every map is played in a Detonation **Custom Room** created by a moderator.
- The first team to win **{roundsToWin} rounds** wins the map. Teams swap sides at halftime.
- Each operator can be picked by only one player per team (the game enforces this).
- Best-of for every round is shown on the bracket. Bo1 = one map, Bo3 = first to two maps.

# Map pool & veto
- The map pool is listed below. Before a match, captains ban and pick maps in turn with a moderator.
- The higher seed starts the veto. In a Bo1, each team bans one map and the last map is played.
- The team that did not pick the map chooses its starting side.

# Check-in & lateness
- Teams check in with a moderator 15 minutes before their match time.
- 10 minutes late: the late team loses the first map. 20 minutes late: the late team loses the match.

# Disconnects & pauses
- If a player disconnects before the first kill of a round, the round can be replayed.
- Each team has 2 tactical pauses of up to 2 minutes per map. Ask the moderator in chat first.

# Fair play
- Cheats, macros, exploits, bug abuse and account sharing are banned and lead to disqualification.
- Be respectful to opponents, casters and staff. Toxic behaviour can lead to penalties.

# Results & disputes
- Moderators enter every score on this website. Results are final once confirmed by a moderator.
- To dispute a result, the captain sends screenshots or a recording to the staff within 15 minutes of the match ending.`;

const RULES_AR = `# عام
- هذه بطولة مجتمعية للعبة Delta Force في وضع **التفجير (5 ضد 5)**.
- بالتسجيل يوافق كل لاعب على هذه القوانين. للمنظمين القرار النهائي في أي حالة غير مذكورة هنا.

# الفرق والتشكيلات
- يتكون الفريق من 5 لاعبين أساسيين ولاعبين احتياطيين كحد أقصى. لا يشارك إلا اللاعبون المسجلون.
- أي تغيير في التشكيلة بعد تسجيل الحضور يحتاج موافقة أحد المشرفين.
- لكل فريق قائد واحد، وهو من يتواصل مع الإدارة ويتحدث باسم الفريق.

# نظام المباريات
- تُلعب كل خريطة في **غرفة مخصصة** لوضع التفجير ينشئها أحد المشرفين.
- يفوز بالخريطة أول فريق يربح **{roundsToWin} جولات**، ويتبادل الفريقان الجهتين في منتصف المباراة.
- لا يمكن اختيار نفس الشخصية لأكثر من لاعب في الفريق الواحد (تفرضه اللعبة).
- عدد الخرائط لكل دور ظاهر في شجرة البطولة: Bo1 خريطة واحدة، Bo3 أول من يفوز بخريطتين.

# الخرائط ونظام الحظر والاختيار
- قائمة الخرائط موجودة في الأسفل. قبل المباراة يتناوب القائدان على حظر واختيار الخرائط بحضور مشرف.
- الفريق صاحب التصنيف الأعلى يبدأ. في مباريات Bo1 يحظر كل فريق خريطة وتُلعب الخريطة المتبقية.
- الفريق الذي لم يختر الخريطة يختار جهة البداية.

# تسجيل الحضور والتأخير
- يسجل الفريق حضوره عند المشرف قبل موعد المباراة بـ15 دقيقة.
- التأخير 10 دقائق: يخسر الفريق المتأخر الخريطة الأولى. التأخير 20 دقيقة: يخسر المباراة.

# انقطاع الاتصال والإيقاف المؤقت
- إذا انقطع اتصال لاعب قبل أول قتل في الجولة يمكن إعادة الجولة.
- لكل فريق إيقافان تكتيكيان مدة كل منهما دقيقتان في كل خريطة، بعد إبلاغ المشرف.

# اللعب النظيف
- يُمنع الغش والماكرو واستغلال الثغرات ومشاركة الحسابات، والعقوبة هي الاستبعاد.
- الاحترام واجب تجاه المنافسين والمعلقين والإدارة، والسلوك المسيء يعرض الفريق للعقوبة.

# النتائج والاعتراضات
- يُدخل المشرفون كل النتائج في هذا الموقع، وتصبح النتيجة نهائية بعد تأكيدها.
- للاعتراض على نتيجة يرسل القائد صوراً أو تسجيلاً للإدارة خلال 15 دقيقة من نهاية المباراة.`;

export const DEFAULT_SETTINGS = {
  name_en: 'Arab Heroes',
  name_ar: 'أبطال العرب',
  subtitle_en: 'Detonation Championship',
  subtitle_ar: 'بطولة التفجير',
  tagline_en: 'Where heroes are known',
  tagline_ar: 'هنا يعرف الأبطال',
  modeLabel_en: 'Detonation 5v5',
  modeLabel_ar: 'التفجير 5 ضد 5',
  prizeAmount: '91,000',
  prizeUnit_en: 'Delta Tickets',
  prizeUnit_ar: 'تذكرة دلتا',
  prizes: DEFAULT_PRIZES,
  logo: null,
  heroImage: null,
  startDate: null,
  endDate: null,
  timezone: 'Asia/Riyadh',
  registrationOpen: true,
  maxTeams: 22,
  minPlayers: 5,
  maxPlayers: 7,
  roundsToWin: 10,
  minutesPerMap: 35,
  parallelMatches: 4,
  maps: [
    { id: 'power-station', name: 'Power Station', image: null },
    { id: 'transit', name: 'Transit', image: null },
    { id: 'shariq-manor', name: 'Shariq Manor', image: null },
  ],
  discordUrl: '',
  tiktokUrl: 'https://www.tiktok.com/@garenadeltaforcemena',
  youtubeUrl: 'https://www.youtube.com/@GARENADELTAFORCEMENA',
  instagramUrl: 'https://www.instagram.com/garenadeltaforcemena/',
  facebookUrl: 'https://www.facebook.com/garenadeltaforcemena/',
  streamUrl: '',
  announcement: { text_en: '', text_ar: '', link: '' },
  rules_en: RULES_EN,
  rules_ar: RULES_AR,
};

// Keys only admins can change. Moderators can edit CONTENT_KEYS.
export const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS);
export const CONTENT_KEYS = ['rules_en', 'rules_ar', 'announcement'];

export const CLASSES = ['assault', 'support', 'engineer', 'recon'];
