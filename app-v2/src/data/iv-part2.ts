import type { AtlasInterview } from "./atlas";

export const IV_PART2: Record<string, AtlasInterview> = {
  /* ===== 游戏研发 gamedev (12) ===== */
  "gm-designer": {
    screens: { zh: "能不能设计出上百小时不崩、可调平衡的系统，讲得清玩家动机和经济循环，而不只是想点子", en: "Systems that stay fun and balanced over hundreds of hours, not just ideas" },
    asks: [
      { zh: "你设计的一个系统上线后数值失衡，怎么定位和调回来？", en: "A live system went out of balance — how did you diagnose and fix it?" },
      { zh: "给一个成长或战斗系统，你会先定义哪几个核心变量？", en: "For a progression or combat system, which core variables do you define first?" },
      { zh: "怎么判断一个机制是有深度，还是只是复杂？", en: "How do you tell real depth from mere complexity?" },
    ],
    insider: { zh: "强的张口先讲玩家动机和留存曲线，能把好玩拆成可调的数值；只堆机制点子、策划案写得程序看不懂的，做不下去", en: "Strong hires start from motivation and translate fun into tunable numbers" },
    followups: [
      { zh: "数值和体验打架时你站哪边，怎么权衡？", en: "When numbers and feel conflict, which wins?" },
      { zh: "你怎么保证策划案不让程序反复返工？", en: "How do you keep the spec from causing rework?" },
    ],
  },
  "gm-level": {
    screens: { zh: "空间节奏和难度曲线的把控，以及不靠文字和箭头就能引导玩家的功力，白盒到成品的迭代纪律", en: "Spatial pacing, wordless guidance, whitebox iteration discipline" },
    asks: [
      { zh: "一个关卡你怎么控制难度曲线和节奏？", en: "How do you shape a level's difficulty curve and pacing?" },
      { zh: "不用箭头和文字，你怎么把玩家引到正确方向？", en: "Without arrows or text, how do you guide the player?" },
      { zh: "白盒阶段你先验证什么，什么时候才让美术进场？", en: "What do you validate in whitebox before art comes in?" },
    ],
    insider: { zh: "行家会讲视线引导、地标和光照动线这些不写字的引导手法；新手堆满敌人和机关，却说不清玩家为什么会走对", en: "Pros lead with sightlines and landmarks, not more enemies" },
    followups: [
      { zh: "关卡被测出来无聊，你怎么诊断问题在哪？", en: "Testers find it boring — how do you diagnose why?" },
    ],
  },
  "gm-narrative": {
    screens: { zh: "叙事能不能服务玩法和系统，而不是硬塞一部小说进去，以及分支和玩家能动性的取舍", en: "Story serving gameplay, and branching under budget" },
    asks: [
      { zh: "剧情和玩法节奏打架时你怎么处理？", en: "When story and gameplay pacing collide, what do you do?" },
      { zh: "分支叙事怎么设计才不让工作量爆炸？", en: "How do you branch without blowing up the workload?" },
      { zh: "不打断操作的前提下，你怎么把世界观交代清楚？", en: "How do you convey the world without interrupting play?" },
    ],
    insider: { zh: "强的把叙事挂在系统上，懂环境叙事和碎片化交代；弱的写一长段过场硬塞，玩家只想跳过", en: "Strong writers hang story on systems; weak ones write skippable cutscenes" },
    followups: [
      { zh: "如果玩家跳过所有剧情，你的设计还成立吗？", en: "If players skip all story, does your design still hold?" },
    ],
  },
  "gm-concept": {
    screens: { zh: "能不能定出统一又可落地的视觉方向，3D 做得出来、预算也扛得住，接受修改快速迭代", en: "A coherent, buildable visual direction that iterates fast" },
    asks: [
      { zh: "给一个题材，你怎么定整体视觉基调和配色？", en: "Given a theme, how do you set tone and palette?" },
      { zh: "你的概念图怎么让下游建模不走样？", en: "How do your concepts keep 3D from drifting off?" },
      { zh: "方案被美术总监推翻重来，你怎么反应？", en: "The art director scraps your work — how do you respond?" },
    ],
    insider: { zh: "行家交的是能落地的设定，会给下游标注结构、材质和比例；新手只出好看的单张，一进 3D 就发现做不出来", en: "Pros hand off buildable sheets with structure notes, not just pretty images" },
  },
  "gm-3d": {
    screens: { zh: "拓扑、UV、贴图的功底，加上能守住目标平台的面数和性能预算", en: "Topology, UV, texturing, and hitting the poly and perf budget" },
    asks: [
      { zh: "移动端一个角色给你三万面，你怎么分配？", en: "30k tris for a mobile character — how do you spend them?" },
      { zh: "法线烘焙出问题，你一般先查什么？", en: "Normal bake looks wrong — what do you check first?" },
      { zh: "PBR 材质在不同光照下发灰，你怎么排？", en: "PBR material goes flat under some lighting — how do you fix it?" },
    ],
    insider: { zh: "强的建模时脑子里带着引擎里的样子和性能预算；弱的追高模精度，一进引擎就掉帧或穿模", en: "Strong artists model with the in-engine result and budget in mind" },
    followups: [
      { zh: "美术效果和帧率冲突，你怎么取舍？", en: "Visual quality vs frame rate — how do you trade off?" },
    ],
  },
  "gm-anim": {
    screens: { zh: "动画在引擎里、在玩家操控下手感好不好，而不只是在 Maya 里漂亮，状态机和融合的意识", en: "Animation that feels good under player control in-engine" },
    asks: [
      { zh: "攻击动画手感差，你会从哪几个方面调？", en: "An attack feels bad — what do you tune?" },
      { zh: "动作衔接卡顿，你怎么处理过渡和融合？", en: "Transitions stutter — how do you blend them?" },
      { zh: "动画和打击判定帧怎么对齐？", en: "How do you align animation with hit frames?" },
    ],
    insider: { zh: "强的懂动画要为操作手感服务，会盯前摇后摇和取消窗口；弱的只做流畅的循环，一操作就发飘发粘", en: "Strong hires obsess over startup, recovery and cancel windows" },
  },
  "gm-techart": {
    screens: { zh: "夹在美术和引擎之间，既要 shader 和管线功力，又要能帮美术解开卡点、守住性能线", en: "Shader and pipeline chops that unblock artists and hold perf" },
    asks: [
      { zh: "美术资产拖垮帧率，你怎么定位是 CPU 还是 GPU 瓶颈？", en: "Assets tank FPS — how do you find if it's CPU or GPU bound?" },
      { zh: "你写过什么工具帮美术提效？", en: "What tooling have you built to speed up artists?" },
      { zh: "一个 shader 效果和性能怎么平衡？", en: "How do you balance a shader's look and cost?" },
    ],
    insider: { zh: "强的既能写 shader 又能搭工具流，还能跟美术和程序两边对话；弱的偏科，要么只会写效果要么只会调性能", en: "The good ones bridge both sides; the weak ones are one-sided" },
    followups: [
      { zh: "Draw call 太高，你从哪几层往下砍？", en: "Draw calls too high — what do you cut, and where?" },
    ],
  },
  "gm-gameplay": {
    screens: { zh: "能不能把模糊的策划案落成健壮好维护的代码，会调手感和时序类问题", en: "Turning fuzzy specs into robust gameplay code, debugging feel" },
    asks: [
      { zh: "策划的需求很模糊，你怎么落成代码？", en: "The design spec is vague — how do you turn it into code?" },
      { zh: "角色移动手感怎么调，涉及哪些参数？", en: "How do you tune movement feel, and which params?" },
      { zh: "一个偶现的战斗 bug，你怎么复现和定位？", en: "A rare combat bug — how do you repro and locate it?" },
    ],
    insider: { zh: "强的会追着策划问边界和意图，代码留扩展口；弱的照字面实现，需求一改就得重写", en: "Strong devs chase intent and leave room; weak ones code literally" },
    followups: [
      { zh: "帧率波动导致物理表现不一致，你怎么解？", en: "Frame-rate swings break physics — how do you fix it?" },
    ],
  },
  "gm-engine": {
    screens: { zh: "底层系统和渲染的深度，内存、GPU 管线、profiling，还有能造出全队都用得上的工具", en: "Low-level systems, rendering depth, profiling, team tooling" },
    asks: [
      { zh: "渲染一帧的时间花在哪，你怎么拆？", en: "Where does a frame's time go — how do you break it down?" },
      { zh: "内存占用过高，你怎么定位和优化？", en: "Memory usage too high — how do you locate and cut it?" },
      { zh: "你实现过的一个渲染特性，性能是怎么控制的？", en: "A rendering feature you built — how did you keep it cheap?" },
    ],
    insider: { zh: "强的对 GPU 和 CPU 到底在干什么有切实的了解，拿 profiler 数据说话；弱的停在会用引擎 API，说不清底层开销", en: "Strong hires reason from the profiler, not from API familiarity" },
  },
  "gm-audio": {
    screens: { zh: "能不能用中间件做随游戏状态变化的交互音频，而不只是交一堆线性音频文件", en: "Adaptive audio via middleware, not just linear sound files" },
    asks: [
      { zh: "用 Wwise 或 FMOD，你怎么让音乐随战斗状态切换？", en: "In Wwise or FMOD, how do you shift music with combat state?" },
      { zh: "大量音效同时触发，你怎么控制混音不糊？", en: "Many SFX fire at once — how do you keep the mix clean?" },
      { zh: "一个音效没有打击感，你会怎么调？", en: "A sound lacks impact — how do you fix it?" },
    ],
    insider: { zh: "强的按游戏状态设计交互音频，懂 RTPC 和分层；弱的只交音频文件，不管在引擎里怎么触发和混", en: "Strong hires design around game state, RTPCs and layering" },
  },
  "gm-qa": {
    screens: { zh: "结构化的测试思路、能复现的高质量缺陷报告，以及对 bug 藏在哪的直觉", en: "Structured testing, reproducible reports, instinct for where bugs hide" },
    asks: [
      { zh: "一个 bug 偶现，你怎么写报告让程序能复现？", en: "A rare bug — how do you write it up so devs can repro?" },
      { zh: "给你一个新功能，你怎么设计测试用例？", en: "New feature — how do you design test cases?" },
      { zh: "时间不够只能测一部分，你怎么定优先级？", en: "Not enough time — how do you prioritize what to test?" },
    ],
    insider: { zh: "强的报告带稳定复现步骤和环境，会挑边界和回归；弱的只写游戏崩了，程序看了没法下手", en: "Strong testers give repro steps and hit edges; weak ones just say it crashed" },
    followups: [
      { zh: "你怎么判断一个 bug 该不该卡上线？", en: "How do you decide if a bug should block release?" },
    ],
  },
  "gm-producer": {
    screens: { zh: "能不能守住 scope、排期和团队士气，还敢做砍东西的硬决定，看的是交付，不是把 Jira 维护得漂亮", en: "Holding scope, schedule and morale, and making the hard cuts" },
    asks: [
      { zh: "里程碑要延期，你怎么砍 scope、跟谁谈？", en: "A milestone will slip — what do you cut, and with whom?" },
      { zh: "美术和程序为一个功能吵起来，你怎么处理？", en: "Art and code clash over a feature — how do you handle it?" },
      { zh: "版本快发了还有一堆 bug，你怎么定发不发？", en: "Ship date near, bugs remain — how do you call it?" },
    ],
    insider: { zh: "强的敢取舍、护得住节奏、风险提前暴露；弱的只搬进度条和开会，真要砍东西就和稀泥", en: "Strong producers cut and surface risk early; weak ones just track tickets" },
    followups: [
      { zh: "你怎么早发现一个功能会做不完？", en: "How do you spot a feature that won't land, early?" },
    ],
  },

  /* ===== AI 基础设施 aiInfra (12) ===== */
  "ai-hw": {
    screens: { zh: "系统级的芯片架构判断，算力、带宽、功耗、面积的取舍，验证和流片纪律", en: "Chip architecture judgment — PPA tradeoffs, verification, tape-out" },
    asks: [
      { zh: "加速卡上算力、内存带宽、功耗三者你怎么权衡？", en: "Compute vs bandwidth vs power on an accelerator — how do you trade off?" },
      { zh: "内存带宽喂不饱计算单元，架构上你怎么解？", en: "Bandwidth can't feed the compute — how do you solve it in architecture?" },
      { zh: "流片前你最担心哪一类问题，怎么提前堵？", en: "What worries you most before tape-out, and how do you catch it?" },
    ],
    insider: { zh: "强的每个取舍都能算出功耗、面积和成本的代价，拿真实约束说话；只跑通仿真、说不清量产和良率的还差一层", en: "Strong hires price every tradeoff in power, area and yield" },
  },
  "ai-ee": {
    screens: { zh: "器件、制程、封装的物理功底，信号完整性、散热和工艺波动对良率的影响", en: "Device and packaging physics — signal integrity, thermal, yield" },
    asks: [
      { zh: "高速信号完整性出问题，你的排查路径是什么？", en: "Signal integrity issues — what's your debug path?" },
      { zh: "先进封装里散热和互连密度怎么权衡？", en: "In advanced packaging, how do you trade thermal against interconnect density?" },
      { zh: "制程波动怎么影响良率，你怎么设计来兜住？", en: "How does process variation hit yield, and how do you design for it?" },
    ],
    insider: { zh: "行家能把器件物理一路算到量产良率上；只会看原理图、碰到工艺和封装实际约束就卡的是新手", en: "Pros connect device physics to yield; novices stall at schematics" },
  },
  "ai-infra-eng": {
    screens: { zh: "能不能建起并跑稳大规模 GPU 集群，调度、网络、存储，让上千张卡持续满载", en: "Building and running large GPU clusters at high utilization" },
    asks: [
      { zh: "千卡训练一张卡挂了，整个任务怎么不白跑？", en: "One GPU dies mid thousand-card run — how do you not lose it all?" },
      { zh: "GPU 利用率上不去，你从哪几层查？", en: "GPU utilization is low — which layers do you check?" },
      { zh: "分布式训练的网络你怎么设计，为什么？", en: "How do you design the network for distributed training, and why?" },
    ],
    insider: { zh: "强的盯集群整体利用率和故障恢复，懂 checkpoint 和网络拓扑；弱的会装卡装驱动，但撑不住规模化的稳定性", en: "Strong hires own utilization and fault recovery, not just setup" },
    followups: [
      { zh: "一次大规模训练中断，你的容错设计是什么？", en: "A big run crashes — what's your fault-tolerance design?" },
    ],
  },
  "ai-sre": {
    screens: { zh: "ML 平台的生产可靠性，SLO 思维、on-call、事故响应、突发负载下的容量和扩缩容", en: "Production reliability — SLOs, on-call, incidents, autoscaling" },
    asks: [
      { zh: "推理服务延迟突然飙高，你的排查顺序是什么？", en: "Inference latency spikes — what's your triage order?" },
      { zh: "你怎么给一个 GPU 服务定 SLO 和容量？", en: "How do you set SLOs and capacity for a GPU service?" },
      { zh: "一次线上事故，你怎么复盘和防复发？", en: "After an incident, how do you review and prevent recurrence?" },
    ],
    insider: { zh: "强的用 SLO 和错误预算说话，事故后改系统不改人；弱的靠人肉救火，复盘停在下次注意", en: "Strong SREs fix systems after incidents, not blame people" },
  },
  "ai-rs": {
    screens: { zh: "研究品味和原创性，能框住真问题、设计实验、讲清前人为什么失败", en: "Research taste and originality — framing problems that matter" },
    asks: [
      { zh: "最近一篇让你改变想法的论文是什么，为什么？", en: "A recent paper that changed your mind — which, and why?" },
      { zh: "一个想法你怎么判断值不值得投几个月去做？", en: "How do you decide an idea is worth months of work?" },
      { zh: "实验结果和预期不符，你怎么处理？", en: "Results defy expectations — what do you do?" },
    ],
    insider: { zh: "强的有自己的研究品味，说得清什么问题重要、为什么；弱的能复现别人的结果，却提不出真正的新问题", en: "Strong scientists pose new problems; weak ones only reproduce" },
    followups: [
      { zh: "你怎么设计一个能证伪自己假设的实验？", en: "How do you design an experiment that could falsify your own hypothesis?" },
    ],
  },
  "ai-re": {
    screens: { zh: "能不能把研究想法搭成又快又稳的实验，会调不收敛的训练、保证可复现，还要懂足够的 ML，能跟科学家一起迭代", en: "Making experiments run fast and correct at scale to enable science" },
    asks: [
      { zh: "训练跑不收敛，你怎么系统排查？", en: "Training won't converge — how do you debug it systematically?" },
      { zh: "你怎么把一个实验的迭代速度提上去？", en: "How do you speed up an experiment's iteration loop?" },
      { zh: "复现一篇论文对不上点数，你怎么查？", en: "A paper won't reproduce — how do you chase the gap?" },
    ],
    insider: { zh: "强的能把实验管线搭得又快又稳，让科学家专注想法；弱的只会跑现成脚本，一改架构就崩", en: "Strong REs build fast, stable pipelines; weak ones only run scripts" },
    followups: [
      { zh: "显存不够跑大 batch，你有哪些手段？", en: "Out of VRAM for a big batch — what levers do you have?" },
    ],
  },
  "ai-mle": {
    screens: { zh: "能不能把验证过的模型做成可靠可扩展的线上服务，权衡延迟、成本和质量", en: "Productionizing a validated model with the right latency-cost-quality tradeoffs" },
    asks: [
      { zh: "一个模型离线指标好、上线效果差，你怎么查？", en: "Offline metrics strong, online weak — how do you diagnose?" },
      { zh: "推理成本太高，你有哪些压缩和加速手段？", en: "Inference costs too much — how do you compress and speed it up?" },
      { zh: "特征线上线下不一致，你怎么解？", en: "Train-serve feature skew — how do you fix it?" },
    ],
    insider: { zh: "强的把模型当成要长期运维的系统，盯线上指标和成本；弱的停在 notebook 里跑高分，不管上线后怎么活", en: "Strong MLEs own the live system and its cost, not just the notebook score" },
    followups: [
      { zh: "模型上线后效果衰减，你怎么发现和应对？", en: "The model decays in production — how do you catch and respond?" },
    ],
  },
  "ai-de": {
    screens: { zh: "能不能建可靠可扩展的数据和特征管线，数据质量、schema 演进、批流和规模化成本", en: "Reliable, scalable data and feature pipelines with quality and lineage" },
    asks: [
      { zh: "一条管线经常延迟或出脏数据，你怎么治？", en: "A pipeline keeps lagging and leaking dirty data — how do you fix it?" },
      { zh: "训练数据规模翻十倍，你的管线要怎么改？", en: "Data grows 10x — how does your pipeline change?" },
      { zh: "你怎么保证特征的质量和一致性？", en: "How do you guarantee feature quality and consistency?" },
    ],
    insider: { zh: "强的把数据质量和可回溯放第一位，管线带监控和血缘；弱的能跑通 ETL，但数据一错就找不到源头", en: "Strong DEs put quality and lineage first; weak ones can't trace an error" },
  },
  "ai-mlops": {
    screens: { zh: "模型全生命周期的管线，版本、模型 CI/CD、漂移监控、可复现部署和 serving", en: "Model lifecycle plumbing — versioning, CI/CD, drift, reproducible deploys" },
    asks: [
      { zh: "你怎么做到一个模型能一键回滚到上个版本？", en: "How do you make a model one-click roll back a version?" },
      { zh: "模型上线后你怎么监控数据漂移和效果衰减？", en: "How do you monitor drift and decay after deploy?" },
      { zh: "从训练到部署，你怎么保证可复现？", en: "From training to deploy, how do you keep it reproducible?" },
    ],
    insider: { zh: "强的把全生命周期做成自动化和可追溯；弱的手动部署，出问题都不知道线上跑的是哪个版本", en: "Strong MLOps automate and trace; weak ones can't say which version is live" },
  },
  "ai-aie": {
    screens: { zh: "能不能做出真能用的 LLM 功能，检索质量、评测、延迟成本，以及处理幻觉和失败模式", en: "Shipping LLM features that work — retrieval, eval, failure handling" },
    asks: [
      { zh: "你的 RAG 检索不准，你从哪几步优化？", en: "RAG retrieval is off — what do you optimize, step by step?" },
      { zh: "怎么评估一个 LLM 功能好不好，别只说感觉？", en: "How do you evaluate an LLM feature beyond gut feel?" },
      { zh: "模型幻觉在生产里你怎么兜底？", en: "How do you guard against hallucination in production?" },
    ],
    insider: { zh: "强的有一套评测和迭代方法，拿数据判断好坏；弱的靠调 prompt 碰运气，说不清为什么这版更好", en: "Strong AIEs have an eval loop; weak ones tweak prompts by luck" },
    followups: [
      { zh: "Agent 多步任务中途出错，你怎么设计恢复？", en: "A multi-step agent errs mid-task — how do you design recovery?" },
    ],
  },
  "ai-pm": {
    screens: { zh: "对可行性和用例价值的判断，能说清模型能做什么、不能做什么，把 eval 指标绑到用户价值", en: "Feasibility and value judgment — scoping what the model can do, eval tied to value" },
    asks: [
      { zh: "一个 AI 需求你怎么判断技术上现在能不能做？", en: "How do you judge if an AI ask is technically feasible now?" },
      { zh: "模型效果达不到预期，产品怎么设计兜底体验？", en: "The model underperforms — how do you design the fallback UX?" },
      { zh: "你怎么给一个 AI 功能定义成功指标？", en: "How do you define success metrics for an AI feature?" },
    ],
    insider: { zh: "强的懂模型能力边界，把 eval 和用户价值挂钩；弱的把 AI 当魔法，需求脱离可行性，也说不清怎么衡量好坏", en: "Strong AI PMs know the capability edge; weak ones treat AI as magic" },
    followups: [
      { zh: "准确率 85% 的功能，你敢不敢上，怎么上？", en: "An 85%-accurate feature — do you ship it, and how?" },
    ],
  },
  "ai-fde": {
    screens: { zh: "能不能在客户脏乱的真实环境里把模型落地，工程能力加上把客户真问题问清楚的本事", en: "Landing a model in a messy customer env — engineering plus problem framing" },
    asks: [
      { zh: "客户现场数据和你预期完全不一样，你怎么办？", en: "On-site data is nothing like you expected — what now?" },
      { zh: "客户提的需求技术上做不到，你怎么谈？", en: "A client ask is technically impossible — how do you handle it?" },
      { zh: "你怎么在客户环境里快速搭一个能用的原型？", en: "How do you stand up a working prototype in a client's env fast?" },
    ],
    insider: { zh: "强的既能写代码又能现场把客户真问题问清楚、快速交出能用的东西；弱的只等清晰需求，面对模糊和脏数据就卡", en: "Strong FDEs code and frame the real problem on-site; weak ones wait for clean specs" },
    followups: [
      { zh: "交付的系统客户自己维护不了，你怎么设计？", en: "The client can't maintain what you delivered — how do you design for that?" },
    ],
  },

  /* ===== 电商自营 ecommerce (13) ===== */
  "ec-buyer": {
    screens: { zh: "对什么好卖的商业直觉和毛利纪律，读需求、管进货预算，不被自己的偏好带偏", en: "Commercial instinct on what sells, margin and open-to-buy discipline" },
    asks: [
      { zh: "你怎么判断一个新品该进多少货？", en: "How do you decide how much of a new SKU to buy?" },
      { zh: "一个品类卖不动、库存积压，你怎么处理？", en: "A category stalls with excess stock — what do you do?" },
      { zh: "你踩过最大的选品坑是什么，学到了什么？", en: "Your worst buying mistake — what did you learn?" },
    ],
    insider: { zh: "强的用数据和周转率选货，对毛利和库存风险敏感；弱的凭个人喜好压货，卖不掉就打折清仓", en: "Strong buyers buy on turnover and margin, not personal taste" },
  },
  "ec-vendor": {
    screens: { zh: "谈判筹码和品类 P&L 的经营，能一边把品类毛利做起来一边管住供应商关系和账期", en: "Negotiation leverage and category P&L ownership" },
    asks: [
      { zh: "跟一个强势供应商谈进价，你的筹码是什么？", en: "Negotiating cost with a strong vendor — what's your leverage?" },
      { zh: "你负责的品类要提毛利，你有哪几个杠杆？", en: "To lift your category's margin, what levers do you pull?" },
      { zh: "供应商断供或涨价，你怎么应对？", en: "A vendor cuts supply or raises price — how do you respond?" },
    ],
    insider: { zh: "强的把品类当一个 P&L 来经营，谈判有数据和替代方案做底；弱的只做订单执行，被供应商牵着走", en: "Strong CMs run a P&L with data and alternatives; weak ones just process orders" },
    followups: [
      { zh: "自有品牌和品牌货，你怎么平衡？", en: "How do you balance private label against branded goods?" },
    ],
  },
  "ec-pricing": {
    screens: { zh: "定量的定价功底，弹性、竞品反应、毛利与销量的取舍，以及建模型和信模型的判断", en: "Quantitative pricing — elasticity, competitive response, margin vs volume" },
    asks: [
      { zh: "你怎么估一个商品的价格弹性？", en: "How do you estimate a product's price elasticity?" },
      { zh: "竞品降价了，你跟不跟，这笔账怎么算？", en: "A competitor cuts price — do you follow, and how do you do the math?" },
      { zh: "自动调价模型给了个反直觉的价，你信不信？", en: "The pricing model outputs a counterintuitive price — do you trust it?" },
    ],
    insider: { zh: "强的懂弹性和交叉影响，会区分该跟的价和不该跟的；弱的只对标竞品价，说不清降价到底赚了还是亏了", en: "Strong analysts know elasticity; weak ones just match competitors blindly" },
    followups: [
      { zh: "降价冲了销量但毛利下滑，这个平衡点你怎么定？", en: "Lower price lifts volume but cuts margin — where's the balance?" },
    ],
  },
  "ec-retailmedia": {
    screens: { zh: "效果营销的严谨度，ROAS 和 ACoS 的账、预算分配、归因，以及带来能赚钱的站内流量", en: "Performance rigor — ROAS math, budget allocation, attribution" },
    asks: [
      { zh: "广告 ROAS 上不去，你从哪几个环节拆？", en: "ROAS won't rise — which levers do you break it into?" },
      { zh: "预算固定，你怎么在多个广告位之间分配？", en: "Fixed budget — how do you split it across placements?" },
      { zh: "站内广告和自然流量怎么平衡，别左手打右手？", en: "How do you balance paid and organic without cannibalizing?" },
    ],
    insider: { zh: "强的算得清每一块广告费带来的增量利润，懂归因；弱的只看点击和曝光，把本来会买的人也算成广告的功劳", en: "Strong hires measure incremental profit; weak ones credit ads for organic buyers" },
    followups: [
      { zh: "你怎么衡量广告的增量，而不是蹭自然转化？", en: "How do you measure ad incrementality, not just borrowed conversions?" },
    ],
  },
  "ec-seo": {
    screens: { zh: "带来能转化又持久的自然流量，搜索意图、站内排序、内容和关键词策略", en: "Durable, discoverable organic traffic that converts" },
    asks: [
      { zh: "一个类目自然流量下滑，你怎么诊断？", en: "A category's organic traffic drops — how do you diagnose it?" },
      { zh: "站内搜索和外部搜索优化，思路有什么不同？", en: "On-site vs external search — how does your approach differ?" },
      { zh: "你怎么判断一批关键词值不值得投入去做？", en: "How do you decide a keyword set is worth the effort?" },
    ],
    insider: { zh: "强的盯能转化的流量和长期可见度，懂搜索意图；弱的只堆关键词和排名，来的流量不买单", en: "Strong strategists chase converting traffic; weak ones chase rankings alone" },
  },
  "ec-pm": {
    screens: { zh: "能不能用产品撬动漏斗指标，问题定义、排优先级、用实验说话，把功能挂到 GMV 上", en: "Moving funnel metrics via product — prioritization, experiments, tied to GMV" },
    asks: [
      { zh: "结算转化率低，你怎么定位问题、排优先级？", en: "Checkout conversion is low — how do you locate it and prioritize?" },
      { zh: "一个功能上线后指标没动，你怎么复盘？", en: "A feature ships and metrics don't move — how do you review it?" },
      { zh: "一堆需求里，你怎么决定先做哪个？", en: "Among many asks, how do you decide what's first?" },
    ],
    insider: { zh: "强的从漏斗数据倒推该做什么，拿实验验证；弱的堆功能清单，说不清每个功能撬动哪个指标", en: "Strong PMs work back from funnel data; weak ones pile features" },
    followups: [
      { zh: "长期留存和短期转化冲突，你怎么取舍？", en: "Long-term retention vs short-term conversion — how do you choose?" },
    ],
  },
  "ec-ux": {
    screens: { zh: "以转化为导向的设计，详情页和结算的摩擦、移动优先，用数据和测试验证，不靠审美", en: "Conversion-oriented design — checkout friction, validated by data" },
    asks: [
      { zh: "详情页跳出率高，你会先改什么？", en: "High PDP bounce — what do you change first?" },
      { zh: "结算流程你怎么减少放弃，有哪些常见坑？", en: "How do you cut checkout abandonment, and what are the traps?" },
      { zh: "你的设计怎么用数据验证，而不是靠好看？", en: "How do you validate a design with data, not taste?" },
    ],
    insider: { zh: "强的拿转化和 A/B 数据说话，懂电商结算的减法；弱的追视觉美感，加了动效反而拖慢下单", en: "Strong designers subtract for conversion; weak ones add decoration that slows checkout" },
  },
  "ec-logistics": {
    screens: { zh: "优化履约网络的成本和时效，路由、承运商组合、单均成本建模，而且要顾到真实约束", en: "Optimizing network cost and speed — routing, carrier mix, cost-per-order" },
    asks: [
      { zh: "单均履约成本要降，你从哪几块入手？", en: "To cut cost per order, where do you start?" },
      { zh: "时效和成本冲突，你怎么给不同订单分配路径？", en: "Speed vs cost — how do you route different orders?" },
      { zh: "一个仓的发货成本异常高，你怎么查？", en: "One FC's ship cost is off — how do you investigate?" },
    ],
    insider: { zh: "强的会建成本模型、在时效和成本间量化取舍；弱的只做报表，提不出能落地省钱的方案", en: "Strong analysts model cost tradeoffs; weak ones just report" },
  },
  "ec-ie": {
    screens: { zh: "仓内的吞吐和人效，流程和布局优化、瓶颈分析、安全", en: "Throughput and labor efficiency inside the FC — bottlenecks, layout, safety" },
    asks: [
      { zh: "拣货是瓶颈，你怎么分析和改善作业流？", en: "Picking is the bottleneck — how do you analyze and improve the flow?" },
      { zh: "大促峰值产能不够，你怎么临时扩？", en: "Peak overruns capacity — how do you flex up?" },
      { zh: "你怎么在提效和员工安全之间平衡？", en: "How do you balance efficiency against worker safety?" },
    ],
    insider: { zh: "强的会做流程和瓶颈分析，拿吞吐和工时数据说话；弱的只提多招人，说不清瓶颈在哪个工位", en: "Strong IEs find the bottleneck station; weak ones just add headcount" },
  },
  "ec-fcmgr": {
    screens: { zh: "规模上来以后还能把运营跑稳，用人和成本达成吞吐与时效，尤其扛得住大促", en: "Running a live op at scale — throughput and SLA through people and cost, at peak" },
    asks: [
      { zh: "大促当天爆仓，你怎么保时效和团队？", en: "The FC floods on peak day — how do you protect SLA and the team?" },
      { zh: "你怎么在人力成本和发货时效之间做平衡？", en: "How do you balance labor cost against ship speed?" },
      { zh: "一个仓出错率高，你怎么找根因、带团队改？", en: "High error rate — how do you find root cause and lead the fix?" },
    ],
    insider: { zh: "强的既懂运营指标又能带住一线团队，峰值稳得住；弱的只盯数字，真出状况压不住现场", en: "Strong managers hold both metrics and the floor under peak" },
  },
  "ec-instock": {
    screens: { zh: "需求预测和库存平衡，既不缺货也不积压，把补货信号回传给采购", en: "Demand forecasting and inventory balance — no stockout, no dead stock" },
    asks: [
      { zh: "你怎么在缺货和积压之间定安全库存？", en: "How do you set safety stock between stockout and overstock?" },
      { zh: "需求预测老是不准，你怎么改进？", en: "Forecasts keep missing — how do you improve them?" },
      { zh: "一个爆款突然断货，你怎么补救和预防？", en: "A hot item stocks out — how do you recover and prevent it?" },
    ],
    insider: { zh: "强的懂预测误差和补货周期，在服务水平和资金占用间算账；弱的只看当前库存，要么频繁断货要么仓里全是滞销", en: "Strong planners weigh service level against tied-up cash" },
    followups: [
      { zh: "大促备货，你怎么定量、避免大促后一堆库存？", en: "For a big sale, how do you stock without a post-sale glut?" },
    ],
  },
  "ec-ds": {
    screens: { zh: "能推动业务的模型，推荐、预测、定价能上线并抬真实指标，评测和 A/B 靠谱", en: "Models that ship and lift real metrics — recs, forecast, pricing, sound A/B" },
    asks: [
      { zh: "推荐模型离线指标高、线上没提升，怎么查？", en: "Recs score high offline but flat online — how do you diagnose?" },
      { zh: "你怎么给一个模型设计线上 A/B 实验？", en: "How do you design an online A/B test for a model?" },
      { zh: "一个预测模型怎么落成业务能用的东西？", en: "How do you turn a forecast model into something the business uses?" },
    ],
    insider: { zh: "强的模型能上线，拿业务增量和 A/B 验证；弱的停在离线跑高 AUC，跟真实收益挂不上钩", en: "Strong DSes ship and prove lift; weak ones chase offline AUC" },
    followups: [
      { zh: "推荐总推热门，长尾和多样性你怎么处理？", en: "Recs keep pushing hits — how do you handle long tail and diversity?" },
    ],
  },
  "ec-swe": {
    screens: { zh: "造出整个业务闭环运转所依赖的平台，可扩展低延迟的推荐和定价服务，峰值下的可靠性", en: "Building the platform the loop runs on — scalable, low-latency, resilient" },
    asks: [
      { zh: "推荐接口要扛大促峰值，你怎么设计和降级？", en: "The recs API must survive peak — how do you design and degrade it?" },
      { zh: "定价引擎要求毫秒级返回，你怎么做？", en: "The pricing engine needs millisecond responses — how do you build it?" },
      { zh: "一个高并发服务超时，你怎么定位和优化？", en: "A high-concurrency service times out — how do you locate and fix it?" },
    ],
    insider: { zh: "强的把模型工程化成稳定低延迟的平台，考虑降级和容量；弱的能写业务逻辑，扛不住峰值和延迟要求", en: "Strong engineers plan for degradation and capacity; weak ones only write logic" },
  },
};
