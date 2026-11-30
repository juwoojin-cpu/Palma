/* ============================================================
   analysis.js — 손금 리딩 엔진
   ------------------------------------------------------------
   1) 데모 리딩  : API 키 없이도 항상 동작하는 풍부한 샘플 해석
   2) AI Vision  : Gemini / OpenAI 비전 모델로 실제 사진 분석
   두 결과는 같은 스키마를 사용하므로 UI는 구분 없이 렌더링합니다.
   ============================================================ */
(function (global) {
  'use strict';

  /* ── 5대 손금 정의 ───────────────────────────────────────── */
  const LINES = [
    { key: 'life',  name: '생명선', en: 'Life Line',   meaning: '생명운 · 건강운 · 삶의 기반' },
    { key: 'head',  name: '두뇌선', en: 'Head Line',   meaning: '판단 · 적성 · 집중' },
    { key: 'heart', name: '감정선', en: 'Heart Line',  meaning: '배우자운 · 연애운 · 감정' },
    { key: 'fate',  name: '운명선', en: 'Fate Line',   meaning: '직업운 · 일의 방향 · 성취' },
    { key: 'wealth',name: '재물선', en: 'Wealth Line', meaning: '금전운 · 수입 · 재물의 흐름' }
  ];

  /* ── 손금별 밴드별 해석 ──────────────────────────────────── */
  const CONTENT = {
    life: {
      strong: {
        title: '뿌리 깊은 생명력',
        body: [
          '엄지 뿌리에서 손목까지 길게 뻗은 생명선이 힘있게 새겨져 있습니다. 타고난 체력과 회복력이 좋아, 잠이 조금 부족해도 다음 날이면 컨디션을 거의 되찾는 편이에요. 몸이 보내는 작은 신호를 일찍 알아채는 감각도 남다르니, 큰 탈 없이 오래 가는 체질입니다.',
          '다만 “나는 괜찮다”는 확신이 무리로 이어질 때가 있습니다. 바쁠수록 30분 먼저 자고, 주말에 한 번은 몸을 완전히 비워 주세요. 그 회복 루틴이 앞으로 10년의 재물운까지 받쳐 줍니다.'
        ],
        keywords: ['회복력', '기초 체력', '장수']
      },
      steady: {
        title: '균형 잡힌 생활력',
        body: [
          '생명선이 곧게 이어지다 손목 근처에서 힘이 살짝 잦아드는 모양입니다. 기본 체력은 든든하지만 수면과 계절 변화에 컨디션이 민감하게 반응하는 편이에요.',
          '주 5회 무리한 운동보다 주 3회의 꾸준함이 훨씬 잘 맞습니다. 몸을 돌보는 데 쓰는 시간은 낭비가 아니라 가장 확실한 투자로 돌아와요. 올해는 하체와 허리, 두 곳만 챙겨도 기운의 질이 달라집니다.'
        ],
        keywords: ['꾸준함', '자기관리', '균형']
      },
      gentle: {
        title: '섬세한 몸, 쉼이 약이 되는 손',
        body: [
          '생명선이 가늘고 중간에 끊겨 보이는 편이라, 체력보다 감각이 예민한 손입니다. 피로를 남보다 빨리 알아차리는 대신 회복도 빨라서, 쉬는 법만 익히면 오히려 잔병이 적은 체질이에요.',
          '카페인과 늦은 밤을 줄이고 손목·어깨를 자주 풀어 주세요. 무리해서 버티기보다 한 박자 쉬어 가는 쪽이 오래 갑니다. 올해는 “더 하기”보다 “비우기”를 선택할 때 몸이 먼저 좋아집니다.'
        ],
        keywords: ['예민한 감각', '회복', '쉼']
      }
    },

    head: {
      strong: {
        title: '선명한 사고, 빠른 판단',
        body: [
          '두뇌선이 손바닥을 가로질러 길고 또렷하게 새겨져 있습니다. 머릿속에서 정리한 생각을 말로 바로 옮기는 능력이 좋아, 회의나 협상에서 상대의 신뢰를 얻기 쉬운 손이에요.',
          '배움에 쓴 돈과 시간은 두 배로 돌아오는 편입니다. 다만 완벽한 답을 기다리다 타이밍을 놓칠 수 있으니, 확신이 70%쯤 들 때 움직이는 습관을 들여 보세요. 생각이 많아 잠들기 어려운 밤에는 메모로 머리를 비우는 것이 약이 됩니다.'
        ],
        keywords: ['판단력', '학습', '표현력']
      },
      steady: {
        title: '여러 일을 굴리는 균형형 두뇌',
        body: [
          '두뇌선이 완만한 곡선으로 손바닥 중앙을 지나갑니다. 한 가지를 깊게 파는 집중력보다 여러 일을 균형 있게 굴리는 능력이 뛰어난 타입이에요.',
          '아이디어는 많은데 실행으로 옮기는 문턱이 조금 높습니다. 하루 25분짜리 작은 마감을 스스로에게 만들어 주면 성과가 눈에 띄게 달라져요. 중요한 결정은 오전에, 정리는 밤에 하는 리듬이 잘 맞습니다.'
        ],
        keywords: ['균형', '실행력', '집중']
      },
      gentle: {
        title: '천천히 깊어지는 사고',
        body: [
          '두뇌선이 짧고 섬세하게 손바닥 안쪽에 머무는 모양입니다. 빠른 판단보다 오래 고민하고 천천히 확신을 쌓는 쪽이에요. 그만큼 한번 내린 결정을 쉽게 흔들지 않는 힘이 있습니다.',
          '머리가 복잡할 때는 결정을 미루는 대신 “오늘 할 수 있는 한 가지”만 정해 보세요. 손으로 쓰는 기록이 이 손에는 특히 잘 맞습니다. 잠들기 전 스마트폰을 30분만 멀리 두면 집중력이 확실히 올라갑니다.'
        ],
        keywords: ['신중함', '직관', '기록']
      }
    },

    heart: {
      strong: {
        title: '깊고 따뜻한 마음',
        body: [
          '감정선이 새끼손가락 아래에서 시작해 검지 쪽으로 길게 휘어 올라갑니다. 감정의 폭이 넓고 표현이 솔직해서, 사람들이 당신 곁에서 편안함을 느끼는 손이에요.',
          '사랑에 빠지면 전부를 주는 편이라 상처도 깊게 남습니다. 그래서 상대를 고르는 기준이 인생에서 가장 중요한 결정이 됩니다. 마음을 다 주기 전에, 그 사람이 당신의 평범한 하루를 어떻게 대하는지 먼저 보세요.'
        ],
        keywords: ['따뜻함', '표현력', '공감']
      },
      steady: {
        title: '정리해서 표현하는 마음',
        body: [
          '감정선이 검지와 중지 사이에서 부드럽게 끝납니다. 감정을 드러내기보다 정리해서 표현하는 편이라, 겉으로는 담담해 보여도 속마음은 훨씬 깊습니다.',
          '관계에서 오해가 생기면 시간이 해결해 주기를 기다리기보다 한 번 더 말해 주는 쪽이 좋아요. 좋아하는 마음을 아껴 두면 상대는 그 크기를 알기 어렵습니다. 올해는 표현을 10%만 더하는 것만으로 관계의 온도가 달라집니다.'
        ],
        keywords: ['담담함', '신뢰', '표현']
      },
      gentle: {
        title: '조용하지만 오래가는 애정',
        body: [
          '감정선이 가늘고 짧게, 손바닥 위쪽에 자리합니다. 감정 기복이 적고 혼자만의 시간에서 에너지를 얻는 타입이에요. 그래서 사람에게 쉽게 기대지 않고, 한번 마음을 열면 오래갑니다.',
          '표현이 적어 무심해 보일 수 있으니, 가까운 사람에게는 짧은 안부라도 먼저 건네 보세요. 감정을 억누르기보다 글로 적어 두면 마음이 한결 가벼워집니다. 당신에게 맞는 관계는 조용하지만 꾸준한 사람입니다.'
        ],
        keywords: ['독립심', '깊은 애정', '여백']
      }
    },

    wealth: {
      strong: {
        title: '돈이 모이는 손',
        body: [
          '약지 아래에서 시작한 재물선이 또렷하게 아래로 뻗어 있습니다. 돈의 흐름을 읽는 감각이 좋아, 남들이 지나치는 기회에서 수익의 실마리를 찾는 편이에요.',
          '버는 힘만큼 지키는 힘도 중요합니다. 들어온 돈의 일정 비율을 자동으로 떼어 두는 시스템을 만들면 재산이 눈덩이처럼 불어납니다. 큰 결정은 조급할 때일수록 하루 미루는 것이 이 손의 법칙입니다.'
        ],
        keywords: ['기회 포착', '저축', '사업 감각']
      },
      steady: {
        title: '꾸준함이 재산이 되는 손',
        body: [
          '재물선이 중간에 한 번 끊겼다가 다시 이어집니다. 한 번에 크게 버는 운보다 여러 번 나눠 버는 운이라, 꾸준함이 결국 재산이 되는 구조예요.',
          '들어오는 돈과 나가는 돈의 간격이 좁아지기 쉬우니 고정지출을 한 번 정리해 보세요. 부수입은 “좋아서 할 수 있는 일”에서 시작할 때 오래갑니다. 올해는 작은 수익을 반복하는 쪽이 크게 이깁니다.'
        ],
        keywords: ['현금 흐름', '부수입', '반복']
      },
      gentle: {
        title: '인연으로 들어오는 재물',
        body: [
          '재물선이 짧고 흐리게 나타납니다. 큰돈을 한 번에 잡는 운보다 필요한 순간에 돈이 들어오는 “인연형” 재물운이에요. 실제로 이런 손은 급할 때 뜻밖의 도움을 받는 일이 많습니다.',
          '돈을 쫓기보다 실력을 쌓는 쪽이 결국 빠릅니다. 지출을 기록하는 습관 하나만 들어도 새는 돈이 눈에 보입니다. 사람을 통해 들어오는 재물이 크니, 관계를 함부로 끊지 마세요.'
        ],
        keywords: ['인연', '실력', '새는 돈']
      }
    },

    fate: {
      strong: {
        title: '한길로 뚜렷한 일의 축',
        body: [
          '손목 가까이에서 시작해 중지 아래까지 끊김 없이 올라오는 운명선이 보입니다. 어릴 때부터 무엇을 할 사람인지가 비교적 또렷했고, 한 분야를 오래 파고들어 결국 이름이 붙는 타입이에요.',
          '다만 이 선이 곧게 뻗을수록 중간에 방향을 트는 일이 어렵습니다. 지금 하는 일이 맞는지 흔들릴 때는 “그만둘 이유”보다 “10년 뒤에도 남을 이유”를 먼저 적어 보세요. 그 기록이 이직·창업의 판단을 정확하게 만들어 줍니다.'
        ],
        keywords: ['직업운', '한 우물', '성취']
      },
      steady: {
        title: '중간에 방향을 트는 운명선',
        body: [
          '운명선이 손바닥 중간에서 한 번 흐려졌다가 다시 이어집니다. 일의 방향이 한 번 바뀌는 손이에요. 그 변화는 실패가 아니라 맞는 자리를 찾아가는 과정으로 읽힙니다.',
          '올해는 그 전환점이 다시 다가올 수 있습니다. 옮길 곳을 정하기 전에 지금 자리에서 무엇을 얻어 갈 수 있는지 먼저 정리해 보세요. 사람을 통해 새 일이 들어오는 흐름이니, 오래된 인연의 연락을 가볍게 넘기지 마세요.'
        ],
        keywords: ['전환점', '이직', '인연']
      },
      gentle: {
        title: '여러 갈래로 열린 일의 길',
        body: [
          '운명선이 짧고 여러 갈래로 갈라져 있습니다. 한 직업에 묶이기보다 여러 일을 오가며 자기 자리를 만들어 가는 손이에요. 그만큼 선택지가 많고, 무엇이든 배우는 속도가 빠릅니다.',
          '다만 갈래가 많을수록 에너지가 흩어지기 쉬워요. 올해는 “지금 가장 잘하는 하나”와 “돈이 되는 하나”를 나눠 적어 보세요. 그 두 개만 남겨도 일의 중심이 잡히고, 남은 힘을 실력을 키우는 데 쓸 수 있습니다.'
        ],
        keywords: ['다재다능', '분산', '중심']
      }
    }
  };

  /* ── 연애·결혼운 / 재물·사업운 / 올해의 조언 ─────────────── */
  const LOVE = {
    strong: {
      title: '인연이 먼저 다가오는 운',
      body: [
        '올해 연애운은 기다리는 쪽보다 움직이는 쪽에 열려 있습니다. 낯선 자리에서 우연히 나눈 대화가 오래 이어질 가능성이 높아요. 특히 계절이 바뀌는 3~4월과 9~10월에 인연의 문이 크게 열립니다.',
        '결혼을 생각한다면 상대의 조건보다 “다툰 뒤에 화해하는 방식”을 보세요. 이 손은 그 부분이 맞는 사람과 만나야 오래갑니다. 서두르지 않아도 올해 안에 방향이 정해질 흐름입니다.'
      ],
      keywords: ['새로운 인연', '3~4월 · 9~10월', '화해의 방식']
    },
    steady: {
      title: '잔잔하지만 오래가는 인연',
      body: [
        '연애운은 잔잔하지만 꾸준합니다. 이미 아는 사람, 혹은 소개로 이어진 인연이 오래 갈 가능성이 큽니다. 설렘보다 편안함이 먼저 오는 관계가 이 손에는 정답이에요.',
        '마음이 있어도 확인부터 하려는 습관이 인연을 늦출 수 있습니다. 한 번은 먼저 고백하거나 먼저 연락하는 쪽을 택해 보세요. 결혼운은 서두르지 않을 때 오히려 가까이 있습니다.'
      ],
      keywords: ['아는 사람', '편안함', '먼저 다가가기']
    },
    gentle: {
      title: '깊어지는 사랑, 느린 시작',
      body: [
        '연애운이 조용한 편입니다. 사람을 많이 만나는 것보다 한 사람과 깊어지는 쪽이 잘 맞아요. 그래서 시작은 느리지만, 한번 시작하면 오래가는 관계를 만듭니다.',
        '마음속으로만 정리하지 말고 한 번은 말로 꺼내 보세요. 올해는 혼자만의 시간과 관계의 시간을 번갈아 두는 것이 핵심입니다. 결혼은 “이 사람과 평범한 저녁을 보낼 수 있는가”로 판단하면 후회가 적습니다.'
      ],
      keywords: ['느린 시작', '깊은 신뢰', '평범한 저녁']
    }
  };

  const MONEY = {
    strong: {
      title: '상승 곡선, 내 이름이 붙는 수익',
      body: [
        '올해 재물운은 상승 곡선입니다. 특히 내가 직접 기획한 일, 부업, 콘텐츠처럼 내 이름이 붙는 수익에서 결실이 보입니다. 상반기보다 하반기에 숫자가 커지는 흐름이에요.',
        '동업이나 공동 투자에는 신중하세요. 이 손은 혼자 결정할 때 판단이 가장 정확합니다. 수익의 20%는 무조건 손대지 않는 돈으로 묶어 두면, 연말에 생각보다 큰 잔고를 만나게 됩니다.'
      ],
      keywords: ['상승 곡선', '부업 · 콘텐츠', '수익의 20%']
    },
    steady: {
      title: '완만하게 쌓이는 재물',
      body: [
        '재물운은 크게 흔들리지 않고 완만하게 오릅니다. 한 번에 큰돈을 노리기보다 매달 조금씩 쌓는 방식이 이 손의 정답이에요. 특히 고정 수입을 안정시키는 일이 올해의 핵심입니다.',
        '지출에서 새는 구멍을 먼저 찾으세요. 구독료, 배달, 충동구매 — 세 가지를 정리하는 것만으로 체감 저축이 달라집니다. 큰 투자는 공부한 뒤에, 작은 투자는 습관처럼 하는 쪽이 좋습니다.'
      ],
      keywords: ['안정', '고정 수입', '새는 지출']
    },
    gentle: {
      title: '버는 것보다 지키는 해',
      body: [
        '올해는 버는 것보다 “지키는 것”이 중요한 해입니다. 예상치 못한 지출이 생기기 쉬우니 비상금을 먼저 만들어 두세요. 재물운은 사람을 통해 들어오는 구조라, 신뢰를 쌓는 일이 곧 돈이 됩니다.',
        '빌려주거나 보증을 서는 일은 올해만큼은 피하세요. 대신 배움에 쓰는 돈은 아끼지 않아도 됩니다. 연말에 작은 수익이 반복되는 구조 하나를 만들면 내년이 훨씬 편해집니다.'
      ],
      keywords: ['비상금', '신뢰', '보증 금물']
    }
  };

  const ADVICE = {
    strong: {
      title: '붉은 말의 해, 속도보다 방향',
      body: [
        '2026년은 병오(丙午)의 해, 불의 기운이 강한 한 해입니다. 이 기운은 시작이 빠른 사람에게 유리하지만, 방향 없이 달리면 열이 먼저 납니다. 올해의 성패는 “무엇을 하느냐”보다 “무엇을 그만두느냐”에서 갈립니다.',
        '3월과 9월에 큰 결정이 몰릴 수 있습니다. 그 두 달만큼은 하루를 비워 두고 결정하세요. 몸을 쓰는 일 — 걷기, 수영 — 이 머리의 과열을 식혀 주고, 그 냉각이 판단의 질을 바꿉니다.'
      ],
      keywords: ['병오년', '3월 · 9월', '멈춤의 용기']
    },
    steady: {
      title: '완만하게 흐르는 해, 정리의 운',
      body: [
        '2026년은 완만하게 흐르는 해입니다. 급격한 변화보다 지금 하는 일을 단단히 다지는 쪽이 이득이에요. 특히 인간관계에서 오래된 인연 하나가 결정적인 도움을 줍니다.',
        '올해는 새로운 것을 늘리는 것보다 이미 가진 것을 정리할 때 운이 트입니다. 옷장, 연락처, 구독 — 버리는 일이 곧 자리를 만드는 일이 됩니다. 5월과 11월에 좋은 소식이 들릴 수 있으니 연락을 놓치지 마세요.'
      ],
      keywords: ['정리', '오래된 인연', '5월 · 11월']
    },
    gentle: {
      title: '안쪽으로 자라는 해',
      body: [
        '2026년은 안쪽으로 자라는 해입니다. 밖으로 드러나는 성과보다 마음의 정리가 먼저 필요한 시기예요. 조급해하지 않아도, 이 한 해에 다진 기초가 내년의 큰 도약이 됩니다.',
        '잠과 식사, 이 두 가지만 지켜도 운의 흐름이 달라집니다. 사람에게 기대는 일을 줄이고 스스로 결정하는 연습을 해 보세요. 10월 이후에 조용히 찾아오는 기회 하나를 놓치지 않으면 충분합니다.'
      ],
      keywords: ['내면', '기초', '10월 이후']
    }
  };

  /* ── 행운템 (쿠팡 파트너스 추천 영역) ─────────────────────── */
  const LUCKY_BY_LINE = {
    life:  { emoji: '🌙', name: '실크 아이마스크', tag: '수면 · 회복', reason: '회복이 곧 운입니다. 깊은 잠이 생명선의 기운을 받쳐 줍니다.', query: '실크 아이마스크' },
    head:  { emoji: '📓', name: '가죽 다이어리', tag: '기록 · 정리', reason: '손으로 쓰는 기록은 두뇌선의 판단을 한 겹 정리해 줍니다.', query: '가죽 다이어리' },
    heart: { emoji: '💗', name: '로즈쿼츠 원석', tag: '감정 · 관계', reason: '감정의 온도를 부드럽게 낮춰 주는 돌로 알려져 있습니다.', query: '로즈쿼츠 원석' },
    wealth:{ emoji: '🧧', name: '붉은 실 팔찌', tag: '재물 · 액땜', reason: '액운을 막고 재물의 흐름을 잇는 전통적인 소품입니다.', query: '붉은 실 팔찌' },
    fate:  { emoji: '🧭', name: '황동 나침반 키링', tag: '방향 · 직업', reason: '일의 방향을 정할 때 곁에 두면 좋은 소품입니다.', query: '나침반 키링' }
  };
  const LUCKY_EXTRA = [
    { emoji: '🕯️', name: '우드 향 캔들', tag: '기운 정돈', reason: '저녁의 향 하나로 하루의 긴장을 낮춰 보세요.', query: '우드향 캔들' },
    { emoji: '🪴', name: '금전수 화분', tag: '공간의 기운', reason: '공간에 생기를 더하면 집중과 기회가 같이 따라옵니다.', query: '금전수 화분' }
  ];

  const COLORS = ['샴페인 골드', '딥 바이올렛', '미드나잇 블루', '로즈 베이지', '포레스트 그린', '아이보리 화이트'];
  const DIRECTIONS = ['동쪽', '서쪽', '남쪽', '북쪽', '동남쪽'];
  const DAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];
  const HAND_INFO = {
    left:  { label: '왼손', meaning: '타고난 운', note: '왼손은 태어날 때부터 지닌 기질과 잠재력을 봅니다.' },
    right: { label: '오른손', meaning: '현재·미래 운', note: '오른손은 지금의 선택과 앞으로 만들어 갈 운을 봅니다.' }
  };

  const HEADLINES = {
    high: [
      '흐름이 열려 있는 손, 지금이 움직일 때',
      '재물과 인연이 함께 따라오는 해',
      '막힌 곳이 뚫리는, 확장의 손금',
      '한 번의 결심이 크게 돌아오는 손'
    ],
    mid: [
      '완만하게, 그러나 확실하게 오르는 손',
      '균형이 강점인 손, 정리가 곧 운',
      '작은 습관이 큰 차이를 만드는 해',
      '기다림이 결실로 바뀌는 흐름'
    ],
    low: [
      '쉬어 가야 더 멀리 가는 손',
      '안쪽을 돌볼수록 밖이 밝아지는 해',
      '속도보다 방향이 중요한 손',
      '작은 것부터 지키면 판이 바뀌는 손'
    ]
  };

  /* ── 유틸 ────────────────────────────────────────────────── */
  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];

  function bandOf(score) {
    if (score >= 76) return 'strong';
    if (score >= 60) return 'steady';
    return 'gentle';
  }
  function bandOfTotal(total) {
    if (total >= 82) return 'high';
    if (total >= 68) return 'mid';
    return 'low';
  }
  const scoreOf = (n) => clamp(Math.round(Number(n) || 0), 40, 99);
  const bandOrder = ['gentle', 'steady', 'strong'];

  /* ── 데모 리딩 생성 ─────────────────────────────────────── */
  function demoReading(opts) {
    const o = opts || {};
    const hand = o.hand === 'right' ? 'right' : 'left';
    const seedStr = (o.seed || '') + '|' + hand + '|' + (o.year || '') + '|' + (o.gender || '');
    const rnd = mulberry32(hashString(seedStr || String(Date.now())));

    // 점수: 손금별로 결이 다르게, 총운은 그 평균 근처
    const scores = {};
    LINES.forEach(function (line, i) {
      const base = 58 + Math.floor(rnd() * 38); // 58~95
      const bias = (i === 2 ? 4 : 0) + (i === 3 ? -3 : 0); // 감정선은 살짝 높게, 재물선은 살짝 낮게
      scores[line.key] = clamp(base + bias, 55, 97);
    });
    const mean = Object.values(scores).reduce((a, b) => a + b, 0) / LINES.length;
    const total = clamp(Math.round(mean + 4 + (rnd() * 6 - 3)), 62, 97);
    const totalBand = bandOfTotal(total);

    const lines = LINES.map(function (meta) {
      const score = scores[meta.key];
      const band = bandOf(score);
      const c = CONTENT[meta.key][band];
      return {
        key: meta.key, name: meta.name, en: meta.en, meaning: meta.meaning,
        score: score, band: band,
        title: c.title, body: c.body.slice(), keywords: c.keywords.slice()
      };
    });

    // 연애운은 감정선 밴드, 재물운은 재물선 밴드, 조언은 총운 밴드를 따른다
    const loveBand = bandOf(scores.heart);
    const moneyBand = bandOf(scores.wealth);
    const adviceBand = { high: 'strong', mid: 'steady', low: 'gentle' }[totalBand];

    const love = Object.assign({}, LOVE[loveBand], {
      band: loveBand,
      body: LOVE[loveBand].body.concat([
        (hand === 'left'
          ? '왼손의 흐름은 타고난 성향을 보여 줍니다. 즉 이 관계의 패턴은 노력으로 바꿀 수 있는 영역이에요.'
          : '오른손의 흐름은 지금의 선택을 반영합니다. 지난 1년의 결정이 그대로 나타난 결과로 읽히니, 올해의 선택이 곧 답입니다.')
      ])
    });

    const money = Object.assign({}, MONEY[moneyBand], { band: moneyBand });
    const advice = Object.assign({}, ADVICE[adviceBand], { band: adviceBand });

    // 행운템: 점수가 낮은 손금 2개 + 보조 아이템 2개
    const weakest = lines.slice().sort((a, b) => a.score - b.score).slice(0, 2).map(l => l.key);
    const luckyItems = [];
    weakest.forEach(function (k) {
      const it = LUCKY_BY_LINE[k];
      if (it) luckyItems.push(Object.assign({}, it));
    });
    const extra = LUCKY_EXTRA[Math.floor(rnd() * LUCKY_EXTRA.length)];
    if (!luckyItems.some(i => i.name === extra.name)) luckyItems.push(Object.assign({}, extra));
    const fallbackItem = Object.values(LUCKY_BY_LINE).find(i => !luckyItems.some(x => x.name === i.name));
    if (luckyItems.length < 4 && fallbackItem) luckyItems.push(Object.assign({}, fallbackItem));

    const luckyMeta = {
      color: pick(COLORS, rnd),
      number: 1 + Math.floor(rnd() * 9),
      direction: pick(DIRECTIONS, rnd),
      day: pick(DAYS, rnd)
    };

    const summary = makeSummary(total, lines, hand);
    const headline = pick(HEADLINES[totalBand], rnd);

    return {
      meta: {
        hand: hand, handLabel: HAND_INFO[hand].label, handMeaning: HAND_INFO[hand].meaning,
        year: o.year || '', gender: o.gender || '',
        source: 'demo', createdAt: new Date().toISOString()
      },
      total: total,
      band: totalBand,
      headline: headline,
      summary: summary,
      keywords: [lines[0].keywords[0], lines[2].keywords[0], lines[3].keywords[0]],
      lines: lines,
      love: love,
      money: money,
      advice: advice,
      lucky: luckyMeta,
      luckyItems: luckyItems.slice(0, 4)
    };
  }

  function makeSummary(total, lines, hand) {
    const strongLine = lines.slice().sort((a, b) => b.score - a.score)[0];
    const weakLine = lines.slice().sort((a, b) => a.score - b.score)[0];
    if (total >= 82) {
      return strongLine.name + '이 가장 힘 있게 뻗어 있습니다. 미루지 않고 움직이는 만큼 돌아오는 해이니, ' + weakLine.name + '만 조금 채워 주면 흐름이 오래갑니다.';
    }
    if (total >= 68) {
      return strongLine.name + '은 든든하게 이어지고 ' + weakLine.name + '은 한 번 끊기는 모양입니다. 정리와 꾸준함이 그대로 재산이 되는 해예요.';
    }
    return '선이 전체적으로 가늘게 이어집니다. 약함이 아니라 쉬어 가라는 신호이니, ' + weakLine.name + '을 돌보는 작은 선택부터 시작해 보세요.';
  }

  /* ── AI 프롬프트 (전문 수상학 판독 기준) ──────────────────── */
  function buildPrompt(o) {
    const handLabel = HAND_INFO[o.hand === 'right' ? 'right' : 'left'].label;
    const handView = o.hand === 'right' ? '현재와 미래의 운' : '타고난 운';
    const q = o.palmQuality || null;
    const qLine = q
      ? '- 손 인식: 손바닥 비율 ' + (q.palmRatio ? q.palmRatio.toFixed(2) : '-') + ', 펴진 손가락 ' + (q.extended != null ? q.extended : '-') + '/4, 정면성 ' + (q.facing === 'palm' ? '손바닥' : q.facing === 'back' ? '손등' : '판별 불가')
      : '';
    const imgCount = (o.images && o.images.length) || (o.imageDataUrl ? 1 : 0);

    const lines = [
      '당신은 동서양 수상학(手相學)을 20년간 연구한 전문 손금 상담가입니다. 첨부된 손바닥 사진을 실제로 관찰해 리딩을 작성하세요.',
      '',
      '[첨부 이미지]',
      imgCount > 1
        ? '- 1번: 손목~손가락 뿌리를 자동으로 크롭·회전 보정한 손바닥 원본\n- 2번: 같은 손바닥의 고대비 흑백 이미지 — 흐릿한 잔선은 이 이미지를 우선해서 보세요'
        : '- 손바닥 사진 1장',
      qLine,
      '',
      '[리딩 대상]',
      '- 손: ' + handLabel + ' (' + handView + ')',
      '- 출생연도: ' + (o.year || '미입력'),
      '- 성별: ' + (o.gender || '미입력'),
      '',
      '[판독 기준 — 반드시 이 기준으로 관찰한 뒤 쓰세요]',
      '1) 선의 형태: 길이, 굵기와 깊이, 끊김·연결, 이중선(쌍선), 가지선(위·아래), 섬(島)·십자·삼각·격자·별 문양.',
      '2) 5대 선의 위치 판독',
      '   - 생명선(생명운·건강운): 검지 뿌리와 엄지 뿌리 사이 시작점, 엄지두덩(금성구)을 감싸는 폭, 끝이 손목에 닿는지. 폭이 넓으면 활동력·체력, 가늘거나 끊기면 회복 관리가 필요한 신호.',
      '   - 두뇌선(판단·적성): 생명선과 붙어 시작하면 신중하고 가족 영향이 큰 손, 떨어져 시작하면 독립심과 결단력. 끝이 월구로 내려가면 상상력·창작, 손바닥 중앙에서 멈추면 현실 감각, 위로 휘면 사업 감각.',
      '   - 감정선(배우자운·연애운): 소지 아래 시작점과 끝의 위치. 끝이 검지 아래면 이상주의·헌신, 중지 아래면 균형·현실, 약지 아래면 담담하고 표현이 적은 애정. 끊김·섬은 관계의 굴곡과 전환 시점.',
      '   - 운명선(직업운): 손목에서 시작하는지, 중간에 끊기거나 가지로 갈라지는지, 중지 뿌리까지 닿는지. 길고 곧으면 한 우물, 끊기면 전환점, 위로 향한 가지는 새 기회.',
      '   - 재물선(금전운): 약지(태양구) 아래로 향하는 선, 손바닥 중앙의 상향 가지, 삼각·사각 문양. 여러 개면 수입원이 여럿, 흐리면 인연을 통해 들어오는 재물.',
      '3) 구(丘) 해석: 금성구(엄지두덩)=생명력·애정, 월구(손목 위 소지 쪽)=상상력·직관, 목성구(검지 아래)=자존심·리더십, 토성구(중지 아래)=책임·절제, 태양구(약지 아래)=명예·재능, 수성구(소지 아래)=재치·사교, 화성구(손바닥 중앙)=추진력. 사진에서 도드라지거나 꺼진 구를 근거로 쓰세요.',
      '4) 왼손은 타고난 기질과 잠재력, 오른손은 지금의 선택과 앞으로 만들어 갈 운으로 해석하세요.',
      '',
      '[작성 규칙]',
      '1. 눈으로 확인한 특징을 먼저 떠올리고, 그 특징에서 해석을 끌어내세요. 사진이 흐리면 그 사실을 한 문장으로 밝힌 뒤 일반적 해석을 제시합니다.',
      '2. 각 항목의 evidence에는 사진에서 실제로 본 특징을 12~25자로 적으세요. (예: "생명선이 손목까지 이어짐")',
      '3. 각 reading은 한국어 존댓말 3~4문장, 문단 2개. 다정하지만 구체적으로, 조언은 오늘 해 볼 수 있는 행동으로.',
      '4. 단정적 예언(질병·사망·투자 수익 보장·이혼 단정)은 금지합니다.',
      '5. 점수는 55~98 사이 정수. total은 5개 선 점수의 흐름과 어울리게.',
      '6. 반드시 아래 스키마의 JSON만 출력하세요. 설명, 마크다운, 코드블록 없이 JSON 객체 하나만.',
      '',
      '[JSON 스키마]',
      '{',
      '  "total": 89,',
      '  "headline": "한 줄 핵심 요약 (25자 내외)",',
      '  "summary": "총평 2문장",',
      '  "keywords": ["키워드1", "키워드2", "키워드3"],',
      '  "lines": {',
      '    "life":  {"score": 88, "title": "소제목", "evidence": "사진에서 본 특징", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '    "head":  {"score": 84, "title": "소제목", "evidence": "사진에서 본 특징", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '    "heart": {"score": 91, "title": "소제목", "evidence": "사진에서 본 특징", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '    "fate":  {"score": 80, "title": "소제목", "evidence": "사진에서 본 특징", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '    "wealth":{"score": 79, "title": "소제목", "evidence": "사진에서 본 특징", "body": ["문단1", "문단2"], "keywords": ["a","b"]}',
      '  },',
      '  "love":  {"title": "소제목", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '  "money": {"title": "소제목", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '  "advice":{"title": "소제목", "body": ["문단1", "문단2"], "keywords": ["a","b"]},',
      '  "lucky": {"color": "행운의 색", "number": 7, "direction": "행운의 방향", "day": "행운의 요일"}',
      '}'
    ];
    return lines.join('\n');
  }

  function extractJSON(text) {
    if (!text) throw new Error('빈 응답');
    let t = String(text).trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('JSON을 찾지 못했습니다');
    return JSON.parse(t.slice(start, end + 1));
  }

  /* ── AI 호출 ────────────────────────────────────────────── */
  function imageList(o) {
    if (Array.isArray(o.images) && o.images.length) return o.images.filter(Boolean);
    return o.imageDataUrl ? [o.imageDataUrl] : [];
  }

  async function callGemini(o) {
    const model = o.model || 'gemini-2.5-flash';
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(o.apiKey);
    const reqParts = [{ text: buildPrompt(o) }];
    imageList(o).forEach(function (d) {
      const base64 = String(d).split(',')[1];
      const mime = (String(d).match(/^data:([^;]+);/) || [])[1] || 'image/jpeg';
      if (base64) reqParts.push({ inline_data: { mime_type: mime, data: base64 } });
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: reqParts }],
        generationConfig: { temperature: 0.85, responseMimeType: 'application/json', maxOutputTokens: 3000 }
      })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error('Gemini ' + res.status + ' · ' + detail.slice(0, 140));
    }
    const data = await res.json();
    const resParts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const text = resParts.map(p => p.text || '').join('');
    return extractJSON(text);
  }

  async function callOpenAI(o) {
    const model = o.model || 'gpt-4o-mini';
    const content = [{ type: 'text', text: buildPrompt(o) }];
    imageList(o).forEach(function (d) {
      content.push({ type: 'image_url', image_url: { url: d, detail: 'high' } });
    });
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + o.apiKey
      },
      body: JSON.stringify({
        model: model,
        temperature: 0.85,
        max_tokens: 2600,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '당신은 전문 손금 상담가입니다. 반드시 요청된 JSON 스키마로만 응답합니다.' },
          { role: 'user', content: content }
        ]
      })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error('OpenAI ' + res.status + ' · ' + detail.slice(0, 140));
    }
    const data = await res.json();
    const text = (((data.choices || [])[0] || {}).message || {}).content || '';
    return extractJSON(text);
  }

  /* ── AI 결과 정규화 (누락 필드는 데모 값으로 보완) ───────── */
  function normalize(raw, base) {
    const out = JSON.parse(JSON.stringify(base));
    if (!raw || typeof raw !== 'object') return out;

    if (Number.isFinite(Number(raw.total))) out.total = clamp(Math.round(Number(raw.total)), 40, 99);
    out.band = bandOfTotal(out.total);
    if (typeof raw.headline === 'string' && raw.headline.trim()) out.headline = raw.headline.trim();
    if (typeof raw.summary === 'string' && raw.summary.trim()) out.summary = raw.summary.trim();
    if (Array.isArray(raw.keywords) && raw.keywords.length) {
      out.keywords = raw.keywords.slice(0, 4).map(String);
    }

    const rawLines = raw.lines || {};
    out.lines = out.lines.map(function (line) {
      const r = rawLines[line.key];
      if (!r) return line;
      const merged = Object.assign({}, line);
      if (Number.isFinite(Number(r.score))) merged.score = clamp(Math.round(Number(r.score)), 40, 99);
      merged.band = bandOf(merged.score);
      if (typeof r.title === 'string' && r.title.trim()) merged.title = r.title.trim();
      if (typeof r.evidence === 'string' && r.evidence.trim()) merged.evidence = r.evidence.trim();
      const body = toParagraphs(r.body || r.reading || r.text);
      if (body.length) merged.body = body;
      if (Array.isArray(r.keywords) && r.keywords.length) merged.keywords = r.keywords.slice(0, 3).map(String);
      return merged;
    });

    ['love', 'money', 'advice'].forEach(function (k) {
      const r = raw[k];
      if (!r) return;
      const merged = Object.assign({}, out[k]);
      if (typeof r.title === 'string' && r.title.trim()) merged.title = r.title.trim();
      const body = toParagraphs(r.body || r.reading || r.text);
      if (body.length) merged.body = body;
      if (Array.isArray(r.keywords) && r.keywords.length) merged.keywords = r.keywords.slice(0, 3).map(String);
      out[k] = merged;
    });

    if (raw.lucky && typeof raw.lucky === 'object') {
      out.lucky = {
        color: String(raw.lucky.color || out.lucky.color),
        number: clamp(Number(raw.lucky.number) || out.lucky.number, 1, 99),
        direction: String(raw.lucky.direction || out.lucky.direction),
        day: String(raw.lucky.day || out.lucky.day)
      };
    }
    return out;
  }

  function toParagraphs(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean);
    return String(v).split(/\n{2,}|\n/).map(s => s.trim()).filter(Boolean);
  }

  /* ── 공개 API ───────────────────────────────────────────── */
  async function analyze(o) {
    const opts = o || {};
    const base = demoReading(opts);
    if (!opts.provider || opts.provider === 'demo' || !opts.apiKey) {
      return Object.assign(base, { meta: Object.assign(base.meta, { source: 'demo' }) });
    }
    try {
      const raw = opts.provider === 'openai' ? await callOpenAI(opts) : await callGemini(opts);
      const merged = normalize(raw, base);
      merged.meta = Object.assign(base.meta, {
        source: opts.provider,
        model: opts.model || (opts.provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash')
      });
      return merged;
    } catch (err) {
      // 실패해도 데모 리딩으로 이어서 진행 (앱이 멈추지 않게)
      base.meta = Object.assign(base.meta, {
        source: 'demo',
        aiError: (err && err.message) || 'AI 호출 실패'
      });
      return base;
    }
  }

  /* 이미지 축소 (전송 용량 절감) */
  function downscaleImage(dataUrl, maxSide) {
    maxSide = maxSide || 1024;
    return new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        } catch (e) {
          resolve(dataUrl);
        }
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  global.PalmReading = {
    LINES: LINES,
    HAND_INFO: HAND_INFO,
    demoReading: demoReading,
    analyze: analyze,
    downscaleImage: downscaleImage,
    buildPrompt: buildPrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
