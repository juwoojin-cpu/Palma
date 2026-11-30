/* ============================================================
   adAdapter.js — 보상형 광고 어댑터
   ------------------------------------------------------------
   웹 프로토타입에서는 "시뮬레이션 광고"를 재생하고,
   Capacitor/Expo 로 앱을 감싸면 아래 주석의 AdMob 구현으로
   이 파일만 교체하면 앱 전체 코드는 그대로 동작합니다.

   사용법
     const ad = PalmAdAdapter.showRewardedAd({
       onLoaded(){},                   // 광고 로드 완료
       onTick(remainSec){},            // 남은 초(시뮬레이션)
       onReward(){},                   // 보상 지급 시점
       onClosed(status){},             // 'rewarded' | 'dismissed' | 'error'
       onError(err){}
     });
     ad.cancel();                      // 중간에 닫기
   ============================================================ */
(function (global) {
  'use strict';

  const DEFAULT_CONFIG = {
    // 'mock'  : 브라우저용 카운트다운 시뮬레이션 (기본값)
    // 'admob' : Capacitor AdMob 플러그인 사용 (네이티브 앱)
    provider: 'mock',

    // AdMob 보상형 광고 단위 ID — 아래 값은 Google 공식 테스트 ID입니다.
    // 출시 전 본인 계정의 광고 단위 ID로 바꾸세요.
    adUnitId: 'ca-app-pub-3940256099942544/5224354917',

    // 시뮬레이션 광고 길이(초). 실제 광고는 SDK가 길이를 결정합니다.
    rewardSeconds: 3,

    // 시뮬레이션에서 "닫기"를 허용할지 (중간 이탈 시 보상 없음)
    allowSkip: true
  };

  const config = Object.assign({}, DEFAULT_CONFIG);

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /* ── 시뮬레이션 광고 ─────────────────────────────────────── */
  function showMockRewarded(opts) {
    const o = opts || {};
    const total = Math.max(1, Number(config.rewardSeconds) || 3);
    let remain = total;
    let timer = null;
    let cancelled = false;
    let finished = false;

    o.onLoaded && o.onLoaded();
    o.onTick && o.onTick(remain);

    timer = setInterval(function () {
      if (cancelled) return;
      remain -= 1;
      if (remain > 0) {
        o.onTick && o.onTick(remain);
      } else {
        clearInterval(timer);
        timer = null;
        if (finished) return;
        finished = true;
        o.onTick && o.onTick(0);
        o.onReward && o.onReward();
      }
    }, 1000);

    return {
      cancel: function () {
        if (finished || cancelled) return;
        cancelled = true;
        if (timer) clearInterval(timer);
        timer = null;
        o.onClosed && o.onClosed('dismissed');
      },
      get finished() { return finished; }
    };
  }

  /* ── AdMob (Capacitor) 구현 예시 ──────────────────────────
     npm i @capacitor-community/admob
     npx cap sync

     import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';

     async function showAdMobRewarded(opts) {
       await AdMob.initialize({ initializeForTesting: false });

       const rewardListener = await AdMob.addListener(
         RewardAdPluginEvents.Rewarded,
         (reward) => { opts.onReward && opts.onReward(reward); }
       );
       const dismissListener = await AdMob.addListener(
         RewardAdPluginEvents.Dismissed,
         () => { rewardListener.remove(); dismissListener.remove();
                 opts.onClosed && opts.onClosed('dismissed'); }
       );

       await AdMob.prepareRewardVideoAd({ adId: config.adUnitId });
       await AdMob.showRewardVideoAd();
     }

     Expo(React Native)라면 react-native-google-mobile-ads 의
     RewardedAd.createForAdRequest(unitId) 로 같은 콜백 구조를 사용합니다.
     ------------------------------------------------------------ */
  async function showAdMobRewarded(opts) {
    const o = opts || {};
    try {
      // 전역에 플러그인이 없으면(웹 미리보기) 시뮬레이션으로 폴백
      if (!global.AdMob || typeof global.AdMob.prepareRewardVideoAd !== 'function') {
        return showMockRewarded(o);
      }
      const AdMob = global.AdMob;
      await AdMob.initialize({ initializeForTesting: true });
      await AdMob.prepareRewardVideoAd({ adId: config.adUnitId });

      let rewarded = false;
      const rl = await AdMob.addListener('onRewarded', function () { rewarded = true; o.onReward && o.onReward(); });
      const dl = await AdMob.addListener('onRewardedVideoAdDismissed', function () {
        rl && rl.remove && rl.remove();
        dl && dl.remove && dl.remove();
        o.onClosed && o.onClosed(rewarded ? 'rewarded' : 'dismissed');
      });

      await AdMob.showRewardVideoAd();
      return { cancel: function () {} };
    } catch (err) {
      o.onError && o.onError(err);
      o.onClosed && o.onClosed('error');
      return { cancel: function () {} };
    }
  }

  const PalmAdAdapter = {
    config: config,

    configure: function (patch) {
      Object.assign(config, patch || {});
      return config;
    },

    /** 보상형 광고가 재생 가능한 상태인지 */
    isRewardedReady: function () {
      if (config.provider === 'admob') return !!global.AdMob;
      return true; // 시뮬레이션은 항상 준비됨
    },

    /**
     * 보상형 광고 재생.
     * @returns {{cancel: Function}} 진행 중인 광고 핸들
     */
    showRewardedAd: function (opts) {
      if (config.provider === 'admob') return showAdMobRewarded(opts);
      return showMockRewarded(opts);
    },

    /** 광고 없이 바로 해제(개발/테스트용) */
    grantWithoutAd: function (opts) {
      const o = opts || {};
      o.onReward && o.onReward();
      o.onClosed && o.onClosed('rewarded');
    }
  };

  global.PalmAdAdapter = PalmAdAdapter;
})(typeof window !== 'undefined' ? window : globalThis);
