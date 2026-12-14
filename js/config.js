/*!
 * config.js — 트립플로우 중앙 설정
 * ---------------------------------------------------------------------------
 * 이 파일 하나에서 커뮤니티(DB·회원)와 광고(AdSense)를 켭니다.
 *
 *  1) Supabase 를 비워 두면 Local Demo Mode 로 동작합니다.
 *     - 샘플 여행기(data/community-demo.json)와 localStorage 로 피드·게시·좋아요를
 *       바로 시험할 수 있습니다. (실제 회원 인증은 아닙니다)
 *  2) supabaseUrl / supabaseAnonKey 를 채우면 실제 커뮤니티 DB·회원 기능이 켜집니다.
 *     설정 방법: README.md 의 "Supabase 설정" 참고, supabase/schema.sql 실행.
 *  3) adsenseClient 가 ca-pub-… 로 시작하면 AdSense 광고가 실제로 로드됩니다.
 *     비어 있으면 레이아웃만 유지한 조용한 광고 자리(CLS 0)로 남습니다.
 * ---------------------------------------------------------------------------
 */
window.TRIPFLOW_CONFIG = {
  /* Supabase 프로젝트 설정 — Dashboard > Project Settings > API */
  supabaseUrl: '',
  supabaseAnonKey: '',

  /* Google AdSense — 승인 후 게시자 ID 와 광고 단위 ID 를 넣으세요. */
  adsenseClient: '',
  adsenseSlots: {
    homeFeed: '',      /* index.html — 가이드 목록과 코스 추천 사이 */
    articleMid: '',    /* guides/*.html · trip.html — 본문 중간 */
    articleBottom: ''  /* guides/*.html · trip.html — 본문 끝/푸터 앞 */
  },

  /* 사이트 기준 주소 (canonical·공유 링크) */
  siteUrl: 'https://hwko.kr'
};
