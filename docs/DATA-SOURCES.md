# 离线数据：来源、生成与许可

[← README](../README.zh-CN.md#-致谢)

App 里的几份词典数据都是随站点发布的文本文件，第一次用到时才下载（文件名带哈希，浏览器长期缓存），之后在浏览器里**分段解析**（每解析十来毫秒让出一次主线程，不卡输入和翻卡）。原始文件不进仓库，用 `scripts/` 里的脚本生成。

## 法语词典（词频、词性、阴阳性、变位）

- 词典数据：Lexique 3.83（词频、词性、大部分名词的性）+ Lefff 3.4（补 Lexique 没标性别的名词，如 main、maison、voiture），生成 `src/lib/gender/fr-dict.txt`（约 2.6 MB，压缩后约 0.5 MB），第一次用到时才下载，文件名带哈希，浏览器长期缓存
  - 重新生成：`node scripts/build-fr-dict.mjs <Lexique383.txt> <lefff-3.4.mlex>`（原始文件不进仓库；Lexique383.txt 在 PyPI 的 pylexique 包里，Lefff 在 FrenchLefffLemmatizer 仓库里）
  - 许可：Lexique 3 是 CC BY-SA 4.0（New, Pallier, Brysbaert & Ferrand），Lefff 是 LGPL-LR（Sagot）。`fr-dict.txt` 是它们的衍生数据，沿用这两个许可
- 动词变位表 `src/lib/gender/fr-verbs.txt`（约 2.1 MB）：变位形式 → 不定式，由 `node scripts/build-fr-verbs.mjs <lefff-3.4.mlex>` 生成，只收词典里已有的动词。许可同 Lefff（LGPL-LR）。词典加载完后趁空闲预加载

## Wiktionnaire：近音、同音、同义、词族、词源

- 数据文件在 `src/lib/wikt/`，都是第一次用到时才下载（首屏不下载），文件名带哈希，浏览器长期缓存：
  - `fr-links.txt`：`原形 \t 近音 \t 同音 \t 同义 \t 词族`，各列用 `,` 分隔（目标 ≤ 1.5 MB）。点到「可能易混」「表达群」筛选、复习背面的「关联」，或在笔记表单里写了表达时下载（概念候选、词族候选要用）
  - `fr-etym.txt`：`原形 \t 词源原文`，取第一条、截到 300 字符（目标 ≤ 3 MB）。笔记表单里写了表达、词源还空着，或展开「背面补充」时下载
  - 只收 `fr-dict.txt` 里词频大于 0 的原形；链接词只留词典里有的，按词频从高到低，每类最多 8 个；关系补成双向（Wiktionnaire 常常只有一边写了）；超过目标大小时从词频最低的原形开始丢
- 重新生成（原始文件不进仓库；流式读取，不解压到磁盘。传网址时边下载边处理，700 MB 的压缩包也不落盘）：

  ```
  node scripts/build-fr-wikt.mjs https://kaikki.org/dictionary/downloads/fr/fr-extract.jsonl.gz
  ```

  也可以先下载再传路径：`node scripts/build-fr-wikt.mjs fr-extract.jsonl.gz`。跑完会打印两个文件的大小、词频前 5000 / 20000 的原形里各列非空的比例，以及几组验收词对（éminent / imminent、ver / verre / vert / vers、seau / sceau / sot / saut…）找没找到
- 来源和许可：[kaikki.org](https://kaikki.org/dictionary/rawdata.html) 的法语维基词典提取（`fr-extract.jsonl.gz`，由 [wiktextract](https://github.com/tatuylonen/wiktextract) 生成，大约每周更新）。内容来自 Wiktionnaire（fr.wiktionary.org），CC BY-SA 4.0；`fr-links.txt`、`fr-etym.txt` 是它的衍生数据，沿用这个许可

## 替代说法与 CEFR 级别：RL-fr、FLELex

- 数据文件在 `src/lib/alts/`，第一次显示替代说法时才下载：
  - `rl-alts.txt`：`义项 \t 编号 \t 例句关键词 \t 下位 \t 平替 \t 近义 \t 上位`，同一列用 `|` 分隔（约 1.8 MB，gzip 后约 0.8 MB）
  - `flelex.txt`：`原形 \t 级别`，级别 = 在 FLELex 某一级教材语料里出现 ≥ 2 次的最低级别。各级语料大小差很多，不能用固定频率阈值（每百万 ≥ 3 次会把 copier 算成 C1，≥ 1 次会让只在 A1 课文里出现过一次的 alcoolisme 成了 A1），所以按每列最常见的非零值（≈ 一篇课文里出现 1 次）换算成次数（约 80 KB）
- 重新生成（原始文件不进仓库）：下载 [RL-fr](https://hdl.handle.net/11403/lexical-system-fr) 解压，和 [FLELex-TT](https://cental.uclouvain.be/cefrlex/flelex/download/) 的 CSV，然后

  ```
  node scripts/build-alts-data.mjs <ls-fr-V3.2 目录> <FleLex_TT.csv>
  ```
- 来源和许可：Réseau Lexical du Français（ATILF，CNRS / Université de Lorraine），CC BY 4.0；FLELex（CENTAL，UCLouvain / Aix-Marseille Université），CC BY-NC-SA。两个文件是它们的衍生数据，沿用各自的许可
