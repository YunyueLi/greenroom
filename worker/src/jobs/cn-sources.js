import sourceCatalog from "../../../config/job-source-catalog.json";
import { jsonResp } from "../http.js";
import { UA, cleanJobText, cnJobQuality, validCnJob, jobDesc, CnSourceError, cnJson } from "./cn-shared.js";

/**
 * `/api/cn-jobs`: Authenticated read-only proxy for 16 public Chinese employer career APIs.
 * Only covers public unauthenticated endpoints (never bypasses request signatures or anti-bot gates);
 * bounded concurrency and per-source caching cap Worker subrequest fanout.
 */
const TENCENT_CITY = { 深圳: 1, 北京: 2, 上海: 3, 广州: 5, 武汉: 6, 杭州: 7, 成都: 8 };
const MEITUAN_CITY = {
  北京: "001001", 上海: "001009", 深圳: "001019002", 广州: "001019001",
  成都: "001023001", 杭州: "001011001", 武汉: "001017001", 香港: "001032",
};

/* 列表不给正文的来源要逐条补详情。七家同时取 20 条会超过 Worker 的子请求预算，
   所以这类来源每页取 4 条。来源层再以四路并发和短缓存约束瞬时与重复扇出。 */
const CN_DETAIL_PAGE_SIZE = 4;

function jobTitleHit(q, ...parts) {
  const compact = (value) => String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const needle = compact(q);
  return !needle || parts.some((part) => compact(part).includes(needle));
}

function cnPage(jobs, hasMore, rawCount = jobs.length) {
  return { jobs, hasMore: !!hasMore, rawCount };
}

/* Hotjob 的 canDelivery 会因为登录态、项目配置等原因变化，不能当作岗位是否在招。
   只在 endDate 能可靠解析时过滤已过期岗位；长期发布或缺日期的岗位继续保留。 */
function cnJobNotExpired(row, now = Date.now()) {
  if (Number(row?.longTermRelease) === 1 || !row?.endDate) return true;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/.exec(String(row.endDate));
  if (!match) return true;
  const deadline = Date.UTC(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Number(match[4] || 23) - 8, Number(match[5] || 59), Number(match[6] || 59),
  );
  return Number.isFinite(deadline) ? deadline >= now : true;
}

function yearRange(min, max) {
  const lo = Number(min);
  const hi = Number(max);
  if (!Number.isFinite(lo) || lo < 0) return "";
  if (!Number.isFinite(hi) || hi < 0) return lo ? `${lo} 年以上` : "";
  if (lo === hi) return lo ? `${lo} 年` : "不限";
  return `${lo}–${hi} 年`;
}

function cnArray(data, path, source) {
  let value = data;
  for (const key of path.split(".")) value = value && typeof value === "object" ? value[key] : undefined;
  if (!Array.isArray(value)) throw new CnSourceError("schema-error", `${source}: missing ${path}[]`);
  return value;
}

async function cnDetails(rows, load) {
  const settled = await Promise.allSettled(rows.map(load));
  const jobs = settled
    .filter((x) => x.status === "fulfilled" && x.value?.desc)
    .map((x) => x.value);
  return {
    jobs,
    partial: settled.some((x) => x.status === "rejected" || !x.value?.desc),
    detailFailures: settled.filter((x) => x.status === "rejected" || !x.value?.desc).length,
    requestCount: settled.length,
  };
}

async function withListRequest(details) {
  const result = await details;
  return { ...result, requestCount: 1 + (result.requestCount || 0) };
}

async function hotjobJobs({ host, suite, sourceId, company, q, page }) {
  const base = `${host}/wecruit/positionInfo`;
  const form = new URLSearchParams({
    isFrompb: "true", recruitType: "2", pageSize: String(CN_DETAIL_PAGE_SIZE),
    currentPage: String(page), postName: q,
  });
  const list = await cnJson(
    `${base}/listPosition/${suite}?iSaJAx=isAjax&request_locale=zh_CN`,
    {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: form.toString(),
    }
  );
  const pageForm = list?.data?.pageForm || {};
  const rows = cnArray(list, "data.pageForm.pageData", sourceId).filter((row) => cnJobNotExpired(row));
  const details = await withListRequest(cnDetails(rows, async (summary) => {
    const detail = await cnJson(
      `${base}/listPositionDetail/${suite}?iSaJAx=isAjax&request_locale=zh_CN`,
      {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: new URLSearchParams({ postId: summary.postId }).toString(),
      }
    );
    const j = detail?.data || {};
    return {
      id: `${sourceId}:${summary.postId}`,
      company,
      role: j.postName || summary.postName || "",
      location: j.workPlaceStr || summary.workPlaceStr || "",
      remote: j.recruitmentType || summary.recruitmentType || "",
      desc: jobDesc(j.workContent, j.serviceCondition),
      url: `${host}/${suite}/pb/social.html?postName=${encodeURIComponent(j.postName || summary.postName || "")}`,
      postedAt: isoTime(j.publishDate || summary.publishDate),
      years: j.workYears || "",
      team: j.orgName || j.department || summary.department || "",
      category: j.postTypeName || summary.postTypeName || "",
    };
  }));
  return { ...details, hasMore: Number(pageForm.currentPage) < Number(pageForm.totalPage) };
}

const CN_SOURCES = {
  // 接口：https://careers.tencent.com/tencentcareer/api/post/Query；GET；2026.08.12 实测 2306 个岗位；城市参数 cityId（编号，热门城市已映射）。
  tencent: {
    label: "腾讯",
    async fetch(q, page, f) {
      const cid = f.city ? TENCENT_CITY[f.city] : 0;
      const u = `https://careers.tencent.com/tencentcareer/api/post/Query?keyword=${encodeURIComponent(q)}` +
        `&pageIndex=${page}&pageSize=20&language=zh-cn` + (cid ? `&cityId=${cid}` : "");
      const d = await cnJson(u, { headers: { "User-Agent": UA, Accept: "application/json" } });
      /* 腾讯在 Code=200、Count=0 时把 Posts 返回为 null。这是已完成的合法零结果，
         只有 Count 非零或响应失败时才继续按 schema-error 处理，避免掩盖真实契约漂移。 */
      const rows = Array.isArray(d?.Data?.Posts)
        ? d.Data.Posts
        : Number(d?.Code) === 200 && Number(d?.Data?.Count) === 0
          ? []
          : cnArray(d, "Data.Posts", "tencent");
      return cnPage(rows.map((j) => ({
        id: "tencent:" + j.PostId,
        company: "腾讯",
        role: j.RecruitPostName || "",
        location: [j.CountryName, j.LocationName].filter(Boolean).join(" · "),
        remote: j.CategoryName || "",
        desc: jobDesc(j.Responsibility, j.Requirement),
        url: String(j.PostURL || `https://careers.tencent.com/jobdesc.html?postId=${j.PostId}`).replace(/^http:/i, "https:"),
        postedAt: isoTime(j.LastUpdateTime),
        years: j.RequireWorkYearsName || "",
        team: j.BGName || "",
        category: j.CategoryName || "",
      })), page * 20 < Number(d?.Data?.Count || 0));
    },
  },
  // 接口：https://hr.163.com/api/hr163/position/queryPage；POST JSON；2026.08.12 实测 2481 个岗位；没有可用的城市参数，代理按地名再筛。
  netease: {
    label: "网易",
    async fetch(q, page, _f) {
      const d = await cnJson("https://hr.163.com/api/hr163/position/queryPage", {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ currentPage: page, pageSize: 20, keyword: q }),
      });
      return cnPage(cnArray(d, "data.list", "netease").map((j) => ({
        id: "netease:" + j.id,
        company: "网易",
        role: j.name || "",
        location: (j.workPlaceNameList || []).join(" · "),
        remote: j.firstPostTypeName || "",
        desc: jobDesc(j.description, j.requirement),
        url: `https://hr.163.com/job-detail.html?id=${j.id}`,
        postedAt: isoTime(j.updateTime || j.publishTime),
        years: j.reqWorkYearsName || "",
        team: j.firstDepName || "",
        category: j.firstPostTypeName || "",
      })), page < Number(d?.data?.pages || 0));
    },
  },
  // 接口：https://zhaopin.meituan.com/api/official/job/getJobList；POST JSON；2026.08.12 实测 2307 个岗位；城市参数 cityList（编号，热门城市已映射）。
  meituan: {
    label: "美团",
    async fetch(q, page, f) {
      const code = MEITUAN_CITY[f.city];
      const d = await cnJson("https://zhaopin.meituan.com/api/official/job/getJobList", {
        method: "POST",
        headers: {
          "User-Agent": UA,
          "Content-Type": "application/json",
          Accept: "application/json",
          Referer: "https://zhaopin.meituan.com/web/position",
        },
        body: JSON.stringify({
          page: { pageNo: page, pageSize: 20 },
          jobShareType: "1",
          keywords: q,
          cityList: code ? [{ code, subCode: [] }] : [],
          department: [],
          jfJgList: [],
          jobType: [{ code: "3", subCode: [] }], // 3 = 社会招聘
          typeCode: [],
          specialCode: [],
        }),
      });
      const upstreamRows = cnArray(d, "data.list", "meituan");
      const rows = upstreamRows.filter((j) => jobTitleHit(q, j.name));
      return cnPage(rows.map((j) => ({
        id: "meituan:" + j.jobUnionId,
        company: "美团",
        role: j.name || "",
        location: (j.cityList || []).map((c) => c.name).filter(Boolean).join(" · "),
        remote: j.jobFamily || "",
        desc: jobDesc(j.jobDuty, j.jobRequirement),
        url: `https://zhaopin.meituan.com/web/position/detail?jobUnionId=${j.jobUnionId}`,
        postedAt: isoTime(j.refreshTime || j.firstPostTime),
        years: j.workYear || "",
        team: (j.department || []).map((x) => x.name).filter(Boolean).join(" / "),
        category: j.jobFamily || "",
      })), rows.length > 0 && page < Number(d?.data?.page?.totalPage || 0), upstreamRows.length);
    },
  },
  // 接口：https://zhaopin.jd.com/web/job/job_list；POST form；2026.08.12 实测 1701 个岗位；城市参数 workCityJson（编号数组，未维护映射时按地名再筛）。
  jd: {
    label: "京东",
    async fetch(q, page, _f) {
      const body = new URLSearchParams({
        pageIndex: String(page), pageSize: "20", workCityJson: "[]", jobTypeJson: "[]",
        jobSearch: q, depTypeJson: "[]",
      });
      const d = await cnJson("https://zhaopin.jd.com/web/job/job_list", {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: body.toString(),
      });
      return cnArray({ rows: d }, "rows", "jd").map((j) => ({
        id: "jd:" + (j.requirementId || j.positionId),
        company: "京东",
        role: j.positionNameOpen || j.positionName || "",
        location: j.workCity || "",
        remote: j.jobType || "",
        desc: jobDesc(j.workContent, j.qualification),
        url: `https://zhaopin.jd.com/web/job-info-detail?requementId=${j.requirementId || j.positionId}`,
        postedAt: isoTime(j.formatPublishTime || j.publishTime),
        years: j.lvlName || "",
        team: j.positionDeptName || "",
        category: j.jobType || "",
      }));
    },
  },
  // 接口：https://hr.xiaomi.com/website/api/agent/searchJobPage；GET；2026.08.12 实测 1794 个岗位；城市参数 cityZhNames 可直接传中文城市名。
  xiaomi: {
    label: "小米",
    async fetch(q, page, f) {
      const u = new URL("https://hr.xiaomi.com/website/api/agent/searchJobPage");
      u.searchParams.set("keyword", q);
      u.searchParams.set("pageSize", "20");
      u.searchParams.set("pageNum", String(page));
      u.searchParams.set("type", "1");
      if (f.city) u.searchParams.set("cityZhNames", f.city);
      const d = await cnJson(u, { headers: { "User-Agent": UA, Accept: "application/json" } });
      const upstreamRows = cnArray(d, "data.list", "xiaomi");
      const rows = upstreamRows.filter((j) => jobTitleHit(q, j.title));
      return cnPage(rows.map((j) => ({
        id: "xiaomi:" + (j.jobPostId || j.id),
        company: "小米",
        role: j.title || "",
        location: (j.cityZhNames || []).join(" · "),
        remote: j.type === 1 ? "社会招聘" : "",
        desc: jobDesc(j.description, j.requirement),
        url: j.url || `https://hr.xiaomi.com/`,
        postedAt: isoTime(j.publishTime),
        years: j.expectedJobLevel || "",
        team: j.levelOneDeptName || "",
        category: "",
      })).filter((j) => j.desc.length >= 80), rows.length > 0 && page < Number(d?.data?.pageTotal || 0), upstreamRows.length);
    },
  },
  // 接口：https://career.oppo.com/ats-candidate-api/open-api/position/queryPositionList；POST JSON；2026.08.12 实测 138 个岗位；城市参数 workCityCodeList（城市编号数组）。
  oppo: {
    label: "OPPO",
    async fetch(q, page, _f) {
      const d = await cnJson("https://career.oppo.com/ats-candidate-api/open-api/position/queryPositionList", {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json", "Tenant-Id": "1000" },
        body: JSON.stringify({
          pageNum: page, pageSize: 20, publishName: q, workCityCodeList: [],
          jobTypeList: [], recruitTypeList: [], shareId: "",
        }),
      });
      return cnPage(cnArray(d, "data.list", "oppo").map((j) => ({
        id: "oppo:" + j.positionId,
        company: "OPPO",
        role: j.publishName || j.jobName || "",
        location: j.workCityName || "",
        remote: j.recruitTypeName || "",
        desc: jobDesc(j.jobDuty, j.workRequire),
        url: `https://career.oppo.com/oppo/recruitment/post/${j.positionId}`,
        postedAt: isoTime(j.publishDate),
        years: yearRange(j.minWorkYears, j.maxWorkYears),
        team: (j.jobDirectionList || []).map((x) => x.directionName).filter(Boolean).join(" / "),
        category: j.jobType || "",
      })), page < Number(d?.data?.pages || 0));
    },
  },
  // 接口：https://hr.vivo.com/api/social/webSite/portal/page；POST JSON；2026.08.12 实测 578 个岗位；城市参数 city_code_list（城市编号数组）。
  vivo: {
    label: "vivo",
    async fetch(q, page, _f) {
      const d = await cnJson("https://hr.vivo.com/api/social/webSite/portal/page", {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          city_code_list: [], company_id: 1, group_id: 1, user_id: null,
          job_category_id_list: [], keyword: q, max_results: 20, page,
          yoe_list: [], loading: true,
        }),
      });
      return cnPage(cnArray(d, "data", "vivo").map((j) => ({
        id: "vivo:" + j.job_id,
        company: "vivo",
        role: j.job_title || "",
        location: (j.job_location_list || []).map((x) => x.city || x.location).filter(Boolean).join(" · "),
        remote: "社会招聘",
        desc: cleanJobText(j.job_desc),
        url: `https://hr.vivo.com/job-detail?_irjc=${encodeURIComponent(j.job_id)}&_irjid=${encodeURIComponent(j.job_id)}`,
        postedAt: isoTime(j.publish_timestamp),
        years: yearRange(j.yoe_min, j.yoe_max),
        team: j.requirement_org_name || "",
        category: j.job_category || "",
      })), page < Number(d?.meta?.page_count || 0));
    },
  },
  // 接口：https://career.huawei.com/reccampportal/services/portal/portalpub/getJob/newHr/page/{pageSize}/{page}；GET；公开入口覆盖有限；没有城市参数，代理按地名再筛。
  huawei: {
    label: "华为",
    async fetch(q, page, _f) {
      const u = `https://career.huawei.com/reccampportal/services/portal/portalpub/getJob/newHr/page/20/${page}` +
        `?curPage=${page}&pageSize=20&jobFamilyCode=&deptCode=&keywords=${encodeURIComponent(q)}` +
        "&searchType=1&orderBy=P_COUNT_DESC&jobType=1";
      const d = await cnJson(u, {
        headers: {
          "User-Agent": UA, Accept: "application/json",
          Referer: "https://career.huawei.com/reccampportal/portal5/social-recruitment.html?countryCode=China",
        },
      });
      return cnPage(cnArray(d, "result", "huawei").map((j) => ({
        id: "huawei:" + j.jobId,
        company: "华为",
        role: j.jobname || j.nameCn || j.jobName || "",
        location: j.jobArea || j.jobAddress || "",
        remote: j.jobType || "",
        desc: jobDesc(j.mainBusiness, j.jobRequire),
        url: `https://career.huawei.com/reccampportal/portal5/social-recruitment-detail.html?jobId=${j.jobId}&dataSource=1`,
        postedAt: isoTime(j.releaseDate || j.lastUpdateDate),
        years: j.workYear ? `${j.workYear} 年以上` : "",
        team: j.deptName || j.deptFullName || "",
        category: j.jobFamilyName || "",
      })), Number(d?.pageVO?.curPage || page) < Number(d?.pageVO?.totalPages || 0));
    },
  },
  // 接口：https://hr.sangfor.com/api/api/connect/token（GET 公共匿名令牌）＋ https://hr.sangfor.com/api/api/Jobs（POST JSON）；2026.08.12 实测 117 个岗位；城市参数 workPlaceId/locationId（编号）。
  sangfor: {
    label: "深信服",
    async fetch(q, page, _f) {
      const token = await cnJson("https://hr.sangfor.com/api/api/connect/token", {
        headers: { "User-Agent": UA, Accept: "application/json" },
      });
      if (!token?.access_token) {
        const error = new Error("深信服公共招聘令牌为空");
        error.requestCount = 1;
        throw error;
      }
      let d;
      try {
        d = await cnJson("https://hr.sangfor.com/api/api/Jobs", {
          method: "POST",
          headers: {
            "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json",
            Authorization: `Bearer ${token.access_token}`,
          },
          body: JSON.stringify({
            channelId: 110, page, pageSize: 20, departmentId: 0, functionId: 0,
            kw: q, locationId: 0, workPlaceId: 0,
          }),
        });
      } catch (cause) {
        const error = new Error("深信服岗位列表请求失败", { cause });
        error.requestCount = 2;
        throw error;
      }
      return { requestCount: 2, jobs: cnArray(d, "data.listData", "sangfor").map((j) => ({
        id: "sangfor:" + j.positionId,
        company: "深信服",
        role: j.title || "",
        location: j.workPlaceText || j.locationText || "地点未注明",
        remote: j.commitment || "",
        desc: cleanJobText(j.description),
        url: `https://hr.sangfor.com/Delivery/${j.positionId}`,
        postedAt: isoTime(j.openedAt || j.appendTime),
        years: yearRange(j.minExperience, j.maxExperience),
        team: j.departmentName || "",
        category: j.functionName || "",
      })) };
    },
  },
  // 接口：https://job.dahuatech.com/talent-pool/api/bs-info/query-hot-position（GET）＋ https://job.dahuatech.com/talent-pool/api/bs-info/query-position（POST JSON）；2026.08.12 实测 52 个岗位；没有城市参数，代理按地名再筛。
  dahua: {
    label: "大华股份",
    async fetch(q, page, _f) {
      const d = await cnJson("https://job.dahuatech.com/talent-pool/api/bs-info/query-hot-position", {
        headers: { "User-Agent": UA, Accept: "application/json" },
      });
      const start = (page - 1) * CN_DETAIL_PAGE_SIZE;
      const rows = cnArray(d, "data", "dahua")
        .filter((j) => jobTitleHit(q, j.jobAdName, j.jobTitle))
        .slice(start, start + CN_DETAIL_PAGE_SIZE);
      return withListRequest(cnDetails(rows, async (summary) => {
        const detail = await cnJson("https://job.dahuatech.com/talent-pool/api/bs-info/query-position", {
          method: "POST",
          headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ id: summary.jobAdId }),
        });
        const j = detail?.data || {};
        const department = typeof summary.departmentName === "object"
          ? summary.departmentName?.description : summary.departmentName;
        return {
          id: "dahua:" + summary.jobAdId,
          company: "大华股份",
          role: j.jobAdName || j.jobTitle || summary.jobAdName || "",
          location: j.workingPlace || summary.workingPlace || summary.detailAddress || "",
          remote: j.kindDescription || "",
          desc: jobDesc(j.duty, j.require || j.requirements),
          url: `https://job.dahuatech.com/#/PositionApply?id=${summary.jobAdId}`,
          postedAt: isoTime(j.publishDate || j.postDate),
          years: "",
          team: department || "",
          category: j.categoryDescription || "",
        };
      }));
    },
  },
  // 接口：https://wecruit.hotjob.cn/wecruit/positionInfo/listPosition/SU64819a4f2f9d2433ba8b043a ＋ https://wecruit.hotjob.cn/wecruit/positionInfo/listPositionDetail/SU64819a4f2f9d2433ba8b043a；均为 POST form；2026.08.12 实测 272 个岗位；城市参数 workPlace（编号）。
  horizon: {
    label: "地平线",
    fetch(q, page, _f) {
      return hotjobJobs({
        host: "https://wecruit.hotjob.cn", suite: "SU64819a4f2f9d2433ba8b043a",
        sourceId: "horizon", company: "地平线", q, page,
      });
    },
  },
  // 接口：https://career.yonyou.com/wecruit/positionInfo/listPosition/SU67ac41886202cc7916ae3029 ＋ https://career.yonyou.com/wecruit/positionInfo/listPositionDetail/SU67ac41886202cc7916ae3029；均为 POST form；2026.08.12 实测 245 个岗位；城市参数 workPlace（编号）。
  yonyou: {
    label: "用友",
    fetch(q, page, _f) {
      return hotjobJobs({
        host: "https://career.yonyou.com", suite: "SU67ac41886202cc7916ae3029",
        sourceId: "yonyou", company: "用友", q, page,
      });
    },
  },
  // 接口：https://hr.360.cn/v2/index/getlistsearch（POST JSON）＋ https://hr.360.cn/v2/index/getjobone（GET）；2026.08.12 实测 27 个岗位；没有城市参数，代理按地名再筛。
  qihoo360: {
    label: "360集团",
    async fetch(q, page, _f) {
      const headers = {
        "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest", Referer: "https://hr.360.cn/",
      };
      const d = await cnJson("https://hr.360.cn/v2/index/getlistsearch", {
        method: "POST", headers, body: JSON.stringify({ limit: 10000, page: 1 }),
      });
      const start = (page - 1) * CN_DETAIL_PAGE_SIZE;
      const rows = cnArray(d, "data", "qihoo360")
        .filter((j) => jobTitleHit(q, j.title, j.type, j.position))
        .slice(start, start + CN_DETAIL_PAGE_SIZE);
      return withListRequest(cnDetails(rows, async (summary) => {
        const detail = await cnJson(`https://hr.360.cn/v2/index/getjobone?id=${encodeURIComponent(summary.id)}`, { headers });
        const j = detail?.data || {};
        return {
          id: "qihoo360:" + summary.id,
          company: "360集团",
          role: j.title || summary.title || "",
          location: j.area || summary.area || "",
          remote: "社会招聘",
          desc: cleanJobText(j.description),
          url: `https://hr.360.cn/hr/detail/${summary.id}`,
          postedAt: isoTime(j.date || summary.date),
          years: j.year || "",
          team: "",
          category: j.type || summary.type || "",
        };
      }));
    },
  },
  // 接口：https://career.cmbchina.com/api/socialRecruitmentWebsite/job/getList（POST JSON）＋ https://career.cmbchina.com/api/socialRecruitmentWebsite/job/getDetail（GET）；2026.08.12 实测 127 个岗位；城市参数 locationIdList（UUID 数组）。
  cmb: {
    label: "招商银行",
    async fetch(q, page, _f) {
      const headers = {
        "User-Agent": UA, Accept: "application/json, text/plain, */*",
        "Content-Type": "application/json;charset=UTF-8",
        "X-B3-BusinessId": "LZ4101CMBRecruitmentPCFront",
        Referer: "https://career.cmbchina.com/",
      };
      const d = await cnJson("https://career.cmbchina.com/api/socialRecruitmentWebsite/job/getList", {
        method: "POST", headers,
        body: JSON.stringify({
          orgIdList: [], keywords: q, locationIdList: [], pageIndex: page,
          pageSize: CN_DETAIL_PAGE_SIZE, jobTypeIdList: [],
        }),
      });
      return withListRequest(cnDetails(cnArray(d, "body.data", "cmb"), async (summary) => {
        const detail = await cnJson(
          `https://career.cmbchina.com/api/socialRecruitmentWebsite/job/getDetail?publishId=${encodeURIComponent(summary.publishGID)}`,
          { headers }
        );
        const j = detail?.body || {};
        return {
          id: "cmb:" + summary.publishGID,
          company: "招商银行",
          role: j.jobDisplay || summary.jobDisplay || "",
          location: j.locationName || summary.locationName || "",
          remote: "社会招聘",
          desc: jobDesc(j.jobResponsibility, j.jobRequirement),
          url: `https://career.cmbchina.com/positionDetail/social?publishId=${summary.publishGID}`,
          postedAt: "",
          years: "",
          team: j.branchCodeName || summary.branchCodeName || "",
          category: j.jobTypeName || summary.jobTypeName || "",
        };
      }));
    },
  },
  // 接口：https://wecruit.hotjob.cn/wecruit/positionInfo/listPosition/SU6419745cbef57c635fe10142 ＋ https://wecruit.hotjob.cn/wecruit/positionInfo/listPositionDetail/SU6419745cbef57c635fe10142；均为 POST form；2026.08.12 实测 180 个岗位；城市参数 workPlace（编号）。
  huatai: {
    label: "华泰证券",
    fetch(q, page, _f) {
      return hotjobJobs({
        host: "https://wecruit.hotjob.cn", suite: "SU6419745cbef57c635fe10142",
        sourceId: "huatai", company: "华泰证券", q, page,
      });
    },
  },
  // 接口：https://api-web.lixiang.com/osd-hr-recruitment-website/v1/recruit/social/job-page ＋ https://api-web.lixiang.com/osd-hr-recruitment-website/v1/recruit/job/detail；均为 GET；2026.08.12 实测 812 个岗位；没有可用的文字城市参数，代理按地名再筛。
  lixiang: {
    label: "理想汽车",
    async fetch(q, page, _f) {
      const headers = {
        "User-Agent": UA, Accept: "application/json", Origin: "https://www.lixiang.com",
        Referer: "https://www.lixiang.com/",
      };
      const u = new URL("https://api-web.lixiang.com/osd-hr-recruitment-website/v1/recruit/social/job-page");
      u.searchParams.set("page", String(page));
      u.searchParams.set("page_size", String(CN_DETAIL_PAGE_SIZE));
      u.searchParams.set("search", q);
      const d = await cnJson(u, { headers });
      const details = await withListRequest(cnDetails(cnArray(d, "data.items", "lixiang"), async (summary) => {
        const detail = await cnJson(
          `https://api-web.lixiang.com/osd-hr-recruitment-website/v1/recruit/job/detail?job_id=${encodeURIComponent(summary.id)}`,
          { headers }
        );
        const j = detail?.data || {};
        return {
          id: "lixiang:" + summary.id,
          company: "理想汽车",
          role: j.title || summary.title || "",
          location: j.location_title || summary.location_title || "",
          remote: j.job_mode_name || summary.job_mode_name || "",
          desc: jobDesc(j.description, j.requirements),
          url: `https://www.lixiang.com/employ/detail/${summary.id}.html?fromJob=1`,
          postedAt: "",
          years: "",
          team: j.department_title || summary.department_title || "",
          category: j.second_job_function_title || summary.second_job_function_title || "",
        };
      }));
      return { ...details, hasMore: page < Number(d?.data?.total_pages || 0) };
    },
  },
};

const CN_SOURCE_ORDER = sourceCatalog.cnSources.map((source) => source.id);
for (const source of sourceCatalog.cnSources) {
  if (!CN_SOURCES[source.id]) throw new Error(`job source catalog references unknown CN adapter: ${source.id}`);
  if (CN_SOURCES[source.id].label !== source.label) {
    throw new Error(`job source catalog label mismatch: ${source.id}`);
  }
}
for (const id of Object.keys(CN_SOURCES)) {
  if (!CN_SOURCE_ORDER.includes(id)) throw new Error(`CN adapter missing from job source catalog: ${id}`);
}

// 各家的时间格式各写各的：腾讯给「2026年08月07日」，网易给毫秒时间戳。
// 两个 Date.parse 都读不出来，不统一的话前端按时间排序时它们全算 0、沉到最底下——
// 等于接了国内源，用户还是看不到（第一版就是这么埋掉的）。
function isoTime(v) {
  if (v == null || v === "") return "";
  if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) {
    const n = Number(v);
    return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  }
  const cn = String(v).match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (cn) return new Date(Date.UTC(+cn[1], +cn[2] - 1, +cn[3])).toISOString();
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? "" : d.toISOString();
}

async function mapLimit(values, width, task) {
  const pending = [...values.entries()];
  const output = new Array(values.length);
  await Promise.all(Array.from({ length: Math.min(width, values.length) }, async () => {
    while (pending.length) {
      const [index, value] = pending.shift();
      output[index] = await task(value);
    }
  }));
  return output;
}

async function cachedCnSource(id, q, page, filters) {
  const cache = globalThis.caches?.default;
  const key = new Request(
    `https://greenroom-job-cache.invalid/cn/${encodeURIComponent(id)}?q=${encodeURIComponent(q)}` +
    `&page=${page}&city=${encodeURIComponent(filters.city || "")}`,
  );
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const cached = await hit.json();
        const storedAt = cached?.storedAt || null;
        return {
          value: cached?.value ?? cached,
          cache: {
            hit: true,
            storedAt,
            ageSeconds: storedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(storedAt)) / 1000)) : undefined,
          },
        };
      }
    } catch (error) {
      console.log(JSON.stringify({ event: "cn_job_cache_read_error", source: id }));
    }
  }
  const value = await CN_SOURCES[id].fetch(q, page, filters);
  const storedAt = new Date().toISOString();
  if (cache) {
    try {
      await cache.put(key, new Response(JSON.stringify({ value, storedAt }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
      }));
    } catch (error) {
      console.log(JSON.stringify({ event: "cn_job_cache_write_error", source: id }));
    }
  }
  return { value, cache: { hit: false, storedAt, ageSeconds: 0 } };
}

async function cnJobs(url) {
  const q = (url.searchParams.get("q") || "").trim().slice(0, 120);
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const f = {
    city: (url.searchParams.get("city") || "").trim(),
    years: (url.searchParams.get("years") || "").trim(),
  };
  const requested = (url.searchParams.get("src") || "all").trim();
  const want = requested === "all"
    ? CN_SOURCE_ORDER
    : [...new Set(requested.split(",").map((x) => x.trim()).filter((x) => CN_SOURCES[x]))];
  if (requested !== "all" && !want.length) return jsonResp({ error: "bad-source" }, 400);
  if (!q) return jsonResp({ jobs: [], sources: [] });
  const cityHit = (j) => !f.city || (j.location || "").includes(f.city);
  /* 全部官方源都会执行；四路并发约束瞬时扇出，五分钟边缘缓存约束重复搜索。 */
  const runs = await mapLimit(want, 4, async (id) => {
    const fetchedAt = new Date().toISOString();
    try {
      const cached = await cachedCnSource(id, q, page, f);
      const result = cached.value;
      const raw = Array.isArray(result) ? result : Array.isArray(result?.jobs) ? result.jobs : [];
      const upstreamRawCount = Number.isFinite(result?.rawCount) ? Number(result.rawCount) : raw.length;
      /* 正文是匹配、简历定制和预测题的输入，空正文的岗位宁可不返回。地点偶尔是
         上游漏填，不该因此丢掉一份正文完整的岗位，明确标成未注明。 */
      const shaped = raw
        .filter(validCnJob)
        .map((job) => ({
          ...job,
          location: typeof job.location === "string" && job.location.trim() ? job.location : "地点未注明",
          desc: cleanJobText(job.desc),
          jdQuality: cnJobQuality(job.desc),
        }));
      const usable = shaped.filter((job) => job.jdQuality !== "missing");
      const kept = usable.filter(cityHit);
      const completeJdCount = kept.filter((job) => job.jdQuality === "complete").length;
      const partialJdCount = kept.filter((job) => job.jdQuality === "partial").length;
      const transportIncomplete = !!result?.partial;
      const insufficientEvidence = usable.length < raw.length;
      const requestCount = cached.cache.hit ? 0 : Math.max(1, Number(result?.requestCount) || 1);
      const definition = sourceCatalog.cnSources.find((source) => source.id === id);
      const hasMore = typeof result?.hasMore === "boolean"
        ? result.hasMore
        : raw.length >= (definition?.pageSize || 20);
      return {
        jobs: kept,
        source: {
          id,
          label: CN_SOURCES[id].label,
          count: kept.length,
          rawCount: upstreamRawCount,
          usableCount: usable.length,
          filteredCount: kept.length,
          completeJdCount,
          partialJdCount,
          requestCount,
          /* 摘要较短不等于来源没跑完：正文完整度由 partialJdCount 单独说明，前端后续
             还会补全文。只有上游明确截断才可重试；无法核验的候选是真实性不足，重试
             同一页不会变好，不能永远挂成“未完成”。 */
          status: transportIncomplete ? "partial" : insufficientEvidence ? "source-insufficient" : kept.length ? "success" : "zero-results",
          fetchedAt,
          observedAt: fetchedAt,
          contentFetchedAt: cached.cache.storedAt || fetchedAt,
          lastSuccessAt: cached.cache.storedAt || fetchedAt,
          page,
          hasMore,
          nextCursor: hasMore ? String(page + 1) : undefined,
          cache: cached.cache,
          detail: [
            transportIncomplete || insufficientEvidence || partialJdCount > 0
              ? `${result?.detailFailures || raw.length - usable.length || 0} unavailable; ${partialJdCount} partial descriptions`
              : "",
            definition?.coverageNote || "",
          ].filter(Boolean).join(" · ") || undefined,
        },
      };
    } catch (error) {
      const status = error instanceof CnSourceError ? error.status : "network-error";
      return {
        jobs: [],
        source: {
          id,
          label: CN_SOURCES[id].label,
          count: 0,
          rawCount: 0,
          usableCount: 0,
          filteredCount: 0,
          requestCount: Math.max(1, Number(error?.requestCount) || 1),
          status,
          fetchedAt,
          observedAt: fetchedAt,
          page,
          hasMore: false,
          detail: error instanceof CnSourceError ? error.detail : undefined,
        },
      };
    }
  });
  return jsonResp({
    jobs: runs.flatMap((run) => run.jobs),
    sources: runs.map((run) => run.source),
    page,
  }, 200);
}

export { cnJobs, CN_SOURCES, CN_SOURCE_ORDER };
