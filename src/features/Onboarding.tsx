import { ensureDeck, markOnboarded } from '../db/actions';

/** 第一次打开：二选一。不需要 GitHub 也能用，数据先存在这个浏览器里 */
export function Onboarding() {
  return (
    <div className="page onboarding">
      <h1>VCita</h1>
      <p className="muted">不用注册、不用令牌：数据先保存在这台设备的浏览器里，之后随时可以在设置里连接你自己的私有 GitHub 仓库，在多台设备间同步。</p>
      <div className="choices">
        <button type="button" className="choice" onClick={() => void ensureDeck().then(markOnboarded)}>
          <b>直接开始（仅存本机）</b>
          <span>建一个空牌组，直接开始添加单词。也可以之后在"设置 → 数据"里导入 JSON 备份。</span>
        </button>
        <button type="button" className="choice" onClick={() => void markOnboarded().then(() => { location.hash = '#/settings?s=sync'; })}>
          <b>从 GitHub 数据仓库恢复</b>
          <span>已经在别的设备上用过。连接同一个仓库后点"立即同步"。<br />不要先导入备份，否则同一批词会变成两份。</span>
        </button>
      </div>
    </div>
  );
}
