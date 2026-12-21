import "../styles/atlas.css";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CAT_ROLE_BY_ID } from "../data/roles";
import { AtlasExplore } from "./atlas-explore";

/* ============================================================================
   Atlas — 岗位职级图谱
   ----------------------------------------------------------------------------
   One spine, two views. The role catalog (roles.ts) is the backbone; each
   industry is shown either as its 目录 (roles × seniority ladders) or its
   运转图 (how the industry runs) — the SAME industry, two lenses, switched
   inside the content. The operating map is no longer a separate universe; it
   iterates on top of the same job-graph. See atlas-explore.tsx (the shell +
   catalog + role detail) and atlas-flow.tsx (the 运转图 lens).
   ============================================================================ */
export function Atlas() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [deepRole, setDeepRole] = useState<string | null>(null);
  /* 落在运转图那一面、并把这个岗位的席位在图上选中。作战室里那条「打开这张运转图」
     走的是这条路：他已经认定了岗位，跳过去就该直接看到它在图上的位置。 */
  const [onMap, setOnMap] = useState(false);
  /* 还没认定岗位时带过来的招聘标题，落地就是这个名字的搜索结果。 */
  const [deepQuery, setDeepQuery] = useState<string | null>(null);
  /* 从某条机会进来时一直保留这个返回与写回上下文；role/q 消费后不能一起擦掉。 */
  const [opportunityId, setOpportunityId] = useState<string | null>(null);

  /* 三种深链：
       ?role=<目录岗位 id>        打开这个岗位的职级详情（⌘K 走这条）
       ?role=<id>&on=map         落在运转图上，并选中它对应的席位（作战室走这条）
       ?q=<招聘标题>              落在搜索结果上（作战室还没认定岗位时走这条）
     旧的 ?ind= 收下就擦掉：那一版发的是图 id，这里从来没认过它，点过去等于没定位。 */
  useEffect(() => {
    const roleP = searchParams.get("role");
    if (roleP && CAT_ROLE_BY_ID[roleP]) {
      setDeepRole(roleP);
      setOnMap(searchParams.get("on") === "map");
    }
    const qP = searchParams.get("q");
    if (qP && qP.trim()) setDeepQuery(qP.trim());
    const oppP = searchParams.get("opp");
    if (oppP && oppP.trim()) setOpportunityId(oppP.trim());
    if (roleP || qP || searchParams.get("ind")) {
      setSearchParams(oppP ? { opp: oppP } : {}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  return (
    <div className="page atlas">
      <AtlasExplore
        initialRoleId={deepRole}
        initialOnMap={onMap}
        initialQuery={deepQuery}
        opportunityId={opportunityId}
        onConsumeInitial={() => {
          setDeepRole(null);
          setOnMap(false);
        }}
        onConsumeQuery={() => setDeepQuery(null)}
      />
    </div>
  );
}
