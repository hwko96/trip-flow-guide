/*!
 * transit-config.js — 실시간 교통 연동 설정
 * ---------------------------------------------------------------------------
 * 이 파일만 고치면 사이트의 실시간 교통 연동 방식이 바뀝니다.
 * (자세한 설명은 README.md 의 "실시간 교통 API 연결하기" 참고)
 *
 *  demo: true 로 바꾸면 API 키 없이도 "실시간처럼 보이는" 데모 상태를 볼 수 있습니다.
 *        실제 서비스 공개 시에는 반드시 false 로 두세요. (화면에 '데모 데이터' 로 표시됨)
 *        주소창에 ?live=demo 를 붙여도 데모를 켤 수 있습니다.
 */
window.TRIP_TRANSIT_CONFIG = {
  demo: false,

  // 조회 결과 캐시 유지 시간(ms). 너무 짧으면 API 호출이 잦아집니다.
  cacheTtlMs: 30000,

  // 요청 제한 시간(ms)
  requestTimeoutMs: 4500,

  providers: {
    /* 국토교통부 TAGO 버스도착정보 (공공데이터포털)
       - 버스 구간(leg.tago.nodeId)에 정류소 ID가 있어야 동작합니다.
       - data/guides/*.json 의 leg.tago 에 { cityCode, nodeId, routeNo } 를 넣으세요.
       - 공공데이터포털 키는 브라우저에 노출되므로, 실제 운영 시에는
         서버리스 프록시(예: Cloudflare Workers / Vercel Edge)를 두고
         endpoint 를 그곳으로 지정하는 것을 권장합니다. */
    tago: {
      enabled: false,
      apiKey: '',            // 공공데이터포털 서비스키
      endpoint: 'https://apis.data.go.kr/1613000/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList'
    },

    /* Google Routes API (실시간 대중교통 소요 시간)
       - X-Goog-Api-Key 가 브라우저에 노출되므로 키 제한(HTTP 리퍼러) 설정 필수.
       - endpoint 를 지정하면 그 프록시로 GET ?origin=&destination= 요청을 보냅니다. */
    googleRoutes: {
      enabled: false,
      apiKey: '',
      endpoint: ''
    }
  }
};
