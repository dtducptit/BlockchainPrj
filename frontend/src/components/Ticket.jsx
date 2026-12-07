/**
 * Hình tấm vé giấy: thân vé bên trái, cuống vé bên phải, ngăn bởi đường đục lỗ.
 * facts: [[nhãn, giá trị], ...]
 */
export default function Ticket({ kicker, title, badges = [], facts = [], stub, children, muted = false }) {
  return (
    <article className={`tix${muted ? " tix-muted" : ""}`}>
      <div className="tix-main">
        <header className="tix-head">
          {kicker && <span className="tix-kicker">{kicker}</span>}
          <h3 className="tix-title">{title}</h3>
          {badges.length > 0 && (
            <div className="badges">
              {badges.map(([kind, text]) => (
                <span key={text} className={`badge badge-${kind}`}>
                  {text}
                </span>
              ))}
            </div>
          )}
        </header>
        {facts.length > 0 && (
          <dl className="tix-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
      <aside className="tix-stub">{stub}</aside>
    </article>
  );
}
