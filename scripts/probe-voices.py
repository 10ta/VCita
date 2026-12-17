#!/usr/bin/env python3
"""重新生成 shared/edgeVoiceData.js：Edge 朗读的声音列表，去掉别名。

微软的免费朗读接口会把一些声音名字悄悄映射到同一个声音上（2026-12：fr-FR 的 Henri / Rémy 都是 Yves，
Denise / Eloise / Vivienne 都是 Yvette；en-GB 的 Libby / Maisie 是 Sonia、Ryan 是 Thomas）。
只看「能不能合成」或 mp3 字节查不出来（同一个声音两次合成字节也不同），所以这里把每个声音合成出来、
解码成波形，同一地区两两算相关系数：同一个声音 ≈ 0.99，不同声音 < 0.1。

  python3 -m venv ~/.cache/vcita-voice-probe
  ~/.cache/vcita-voice-probe/bin/pip install edge-tts miniaudio numpy
  ~/.cache/vcita-voice-probe/bin/python scripts/probe-voices.py
"""
import asyncio, datetime, pathlib, re, sys
import numpy as np, miniaudio, edge_tts

OUT = pathlib.Path(__file__).resolve().parent.parent / 'shared' / 'edgeVoiceData.js'
# 微软的列表会变（2026-12 en-GB 只剩 Hollie / Oliver，Sonia、Ryan 等不再列出但照样能合成）。
# 以前收过的名字（上一版 edgeVoiceData.js 的声音和别名，加上下面这些）都继续探测：
# 读出来是独立的声音就照收，是别名就写进 ALIASES，让老的选择和缓存能映射过去
EXTRA = {
    'fr-FR-DeniseNeural': 'F', 'fr-FR-HenriNeural': 'M', 'fr-FR-EloiseNeural': 'F',
    'fr-FR-VivienneMultilingualNeural': 'F', 'fr-FR-RemyMultilingualNeural': 'M', 'zh-CN-XiaoxuanNeural': 'F',
    'en-GB-LibbyNeural': 'F', 'en-GB-MaisieNeural': 'F', 'en-GB-RyanNeural': 'M', 'en-GB-SoniaNeural': 'F',
    'en-GB-ThomasNeural': 'M', 'it-IT-ElsaNeural': 'F', 'it-IT-GiuseppeMultilingualNeural': 'M',
}


def previous():
    """上一版生成结果里的名字和性别（别名取实际声音的性别）"""
    if not OUT.exists():
        return {}
    text = OUT.read_text()
    known = dict(re.findall(r'^(\S+Neural) ([FM])$', text, re.M))
    for k, v in re.findall(r"'(\S+Neural)': '(\S+Neural)'", text):
        if v in known:
            known[k] = known[v]
    return known
TEXTS = ['1, 2, 3, 4, 5, 6, 7, 8, 9, 10.', 'Paris, Tokyo, Montréal, Berlin, 2026.']
SAME = 0.9  # 相关系数高于它算同一个声音（实测同声音 ≥ 0.99，不同声音 ≤ 0.1）
sem = asyncio.Semaphore(4)


async def synth(voice, text):
    for attempt in range(4):
        try:
            async with sem:
                buf = bytearray()
                async for c in edge_tts.Communicate(text, voice).stream():
                    if c['type'] == 'audio':
                        buf += c['data']
            if buf:
                d = miniaudio.decode(bytes(buf), output_format=miniaudio.SampleFormat.FLOAT32, nchannels=1, sample_rate=24000)
                return np.frombuffer(d.samples, dtype=np.float32)
        except Exception:
            pass
        await asyncio.sleep(2 * (attempt + 1))
    return None


def corr(a, b, lag=480):
    """时间错开 ±20 ms 内的最大归一化相关"""
    if abs(len(a) - len(b)) > 0.05 * max(len(a), len(b)):
        return 0.0
    n = min(len(a), len(b)) - 2 * lag
    if n <= 0:
        return 0.0
    x = a[lag:lag + n]
    nx = np.linalg.norm(x) + 1e-9
    best = 0.0
    for s in range(-lag, lag + 1, 8):
        y = b[lag + s:lag + s + n]
        best = max(best, float(np.dot(x, y) / (nx * (np.linalg.norm(y) + 1e-9))))
    return best


async def main():
    listed = {v['ShortName']: v['Gender'][0] for v in await edge_tts.list_voices()}
    extra = {**EXTRA, **previous()}
    extra = {k: v for k, v in extra.items() if k not in listed}
    gender = {**extra, **listed}
    names = sorted(gender)
    by_locale = {}
    for n in names:
        by_locale.setdefault(n.rsplit('-', 1)[0], []).append(n)
    groups = [vs for vs in by_locale.values() if len(vs) > 1]
    todo = [v for vs in groups for v in vs]
    todo += [v for v in extra if v not in todo]  # 额外名字一定要试：合成不出来的不收
    print(f'{len(listed)} 个官方声音，{len(extra)} 个额外名字；合成 {len(todo)} 个…', file=sys.stderr)
    first = dict(zip(todo, await asyncio.gather(*(synth(v, TEXTS[0]) for v in todo))))
    failed = [v for v in todo if first[v] is None]

    alias = {}  # 别名 → 实际声音
    for vs in groups:
        ok = [v for v in vs if first[v] is not None]
        cands = [(a, b) for i, a in enumerate(ok) for b in ok[i + 1:] if corr(first[a], first[b]) > SAME]
        for a, b in cands:  # 第二句再确认一次
            pa, pb = await asyncio.gather(synth(a, TEXTS[1]), synth(b, TEXTS[1]))
            c = corr(pa, pb) if pa is not None and pb is not None else 0.0
            print(f'  {a} ≈ {b}: {c:.3f}', file=sys.stderr)
            if c <= SAME:
                continue
            # 保留官方列表里的；都在（或都不在）列表里时取字母序靠前的
            ra, rb = alias.get(a, a), alias.get(b, b)
            keep, drop = sorted([ra, rb], key=lambda v: (v not in listed, v))
            if keep == drop:
                continue
            alias[drop] = keep
            for k, t in alias.items():
                if t == drop:
                    alias[k] = keep
    for v in extra:  # 额外名字合成不出来（已下线）的不收
        if v not in alias and first.get(v) is None:
            alias[v] = None
    alias_out = {k: v for k, v in sorted(alias.items()) if v}
    keep = [n for n in names if n not in alias and (n in listed or first.get(n) is not None)]

    today = datetime.date.today().isoformat()
    lines = [
        f'// 由 scripts/probe-voices.py 生成（{today}，edge-tts {edge_tts.__version__}），不要手改。',
        '// VOICE_DATA：微软列表里（加上实测能合成的几个未列出的名字）读出来互不相同的声音，\'名字 性别\'（F / M）。',
        '// ALIASES：名字能用、读出来却是另一个声音的（别名 → 实际的声音）。下拉框不列别名；老的选择和音频缓存按它映射。',
        'export const VOICE_DATA = `',
        *[f'{n} {gender[n]}' for n in keep],
        '`;',
        '',
        'export const ALIASES = {',
        *[f"  '{k}': '{v}'," for k, v in alias_out.items()],
        '};',
        '',
    ]
    OUT.write_text('\n'.join(lines))
    print(f'写入 {OUT}：{len(keep)} 个声音，{len(alias_out)} 个别名', file=sys.stderr)
    for k, v in alias_out.items():
        print(f'  {k} → {v}', file=sys.stderr)
    if failed:
        print('三次都没合成出来（照列表保留，没法判断是不是别名）：' + ', '.join(failed), file=sys.stderr)


asyncio.run(main())
