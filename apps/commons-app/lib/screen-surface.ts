export type ScreenAction = {
  action: "open" | "inspect" | "point" | "highlight" | "click" | "select" | "fill" | "scroll" | "back" | "close";
  destination?: string;
  id?: string;
  target?: string;
  value?: string;
};
export type ScreenReply = { ok: boolean; message: string; page?: string; controls?: string[] };
export type LocationBox = { x: number; y: number; width: number; height: number };
type Surface = ScreenReply & { box?: LocationBox };

// This function is also embedded verbatim in the opaque sandbox. Keep it
// self contained. Neither side accepts selectors, scripts or arbitrary URLs.
export function operate(doc: Document, input: ScreenAction, commit: boolean, sandbox: boolean): Surface {
  const fail = (message: string) => ({ ok: false, message });
  const view = doc.defaultView;
  if (!view) return fail("The page closed.");
  const clean = (text?: string | null) => (text || "").replace(/\s+/g, " ").trim();
  const sensitive = /password|secret|token|credential|card number|api[- ]?key|passcode|verification code|one[- ]time|recovery|private key|[\w.-]+@[\w.-]+\.\w+/i;
  const privateField = 'input[type=password],input[type=hidden],input[type=file],input[type=email],input[type=tel],[autocomplete^=cc-],[autocomplete*=password],[data-private],[data-sensitive],[aria-hidden=true],[hidden],[inert]';
  const visible = (el: Element) => !el.closest(privateField) && el.getClientRects().length && view.getComputedStyle(el).visibility === "visible";
  const label = (el: Element) => clean(el.getAttribute("aria-label") || el.getAttribute("title") ||
    el.getAttribute("placeholder") || (el as HTMLInputElement).labels?.[0]?.textContent ||
    (el as HTMLElement).innerText || el.textContent);
  const controls = 'button,[role=button],[role=tab],a[href],[role=menuitem],[role=option],summary,input,textarea,select,[role=switch]';
  const scope = doc.querySelector('[role=dialog][data-state=open]') || doc;
  const candidates = (selector: string) => Array.from(scope.querySelectorAll<HTMLElement>(selector))
    .slice(0, 1200).filter(visible).map(el => ({ el, name: label(el) }))
    .filter(({ name }) => name && name.length <= 120 && !sensitive.test(name));
  const items = candidates(controls);
  if (input.action === "inspect") {
    const headings = candidates("h1,h2,h3,[role=heading]").slice(0, 8);
    // A counter or result often changes without changing the button label.
    // Only collect short output from the isolated draft, never page copy or form values.
    const output = sandbox ? candidates('output,[role=status],p,span,strong,div')
      .filter(({ el }) => !el.closest(controls + ',form,[contenteditable]') && el.childElementCount === 0)
      .map(({ el, name }) => {
        // A named output can keep its accessible label ("Count") while its
        // visible value changes. Never read .value or send hidden form text.
        const text = clean(el.innerText);
        if (!text || (el.tagName === "DIV" && !/^.{0,24}\d{1,10}.{0,12}$/.test(text))) return "";
        return text === name ? text : name + ": " + text;
      })
      .filter(text => text && text.length <= 120 && !sensitive.test(text) && !/\d{12}/.test(text))
      .slice(0, 10) : [];
    const selected = items.filter(({ el }) => !/^show (source|preview)$/i.test(el.getAttribute("aria-label") ?? "") &&
        el.matches('[aria-pressed=true],[aria-selected=true],[aria-current=page]'))
      .map(({ name }) => ("Selected: " + name).slice(0,120)).slice(0, 6);
    const lineCount = sandbox ? 0 : Number(scope.querySelector("[data-code-lines]")?.getAttribute("data-code-lines")) || scope.querySelectorAll("[data-line]").length;
    const source = lineCount ? [`Source view, ${lineCount} lines. Highlight by number, e.g. Line 1.`] : [];
    // Only report the short readout from the built-in virtual bench.
    // Arbitrary user program output must stay out of the host surface.
    const sim = sandbox ? [] : candidates('.design-studio [data-commons-simulation=virtual]').map(c => c.name);
    // The 3D inspector lists mapped parts. Expose those labels so a spoken
    // selection can use the exact part name, without reading other forms.
    const trace = sandbox ? [] : items.flatMap(({ el }) => {
      if (el.tagName !== "SELECT" || !el.matches('.design-studio select:is([aria-label="Add part"],[aria-label="Wiring focus"],[aria-label="Test channel"],[aria-label="Actuator drive"],[aria-label="Trace connections"],[aria-label="Joint"],[aria-label="Cable"],[aria-label="Select shape"]),.wire-library select[aria-label="Component category"]')) return [];
      const joint=el.getAttribute("aria-label")==="Joint", shape=el.getAttribute("aria-label")==="Select shape";
      return Array.from((el as HTMLSelectElement).options)
        .filter(o => !o.disabled && !o.hidden && !o.closest(privateField))
        .map(o => ({ text: clean(o.textContent), selected: o.selected }))
        .filter(o => o.text && o.text.length <= 90 && !sensitive.test(o.text) && !/\d{12}/.test(o.text))
        .sort((a,b) => Number(b.selected) - Number(a.selected)).slice(0,shape?1:joint?8:9)
        .map(o => (shape?"Part: ":joint?(o.selected?"Joint: ":"Joint option "):(o.selected ? "Tracing " : "Trace option ")) + o.text);
    });
    const names = [...new Set([...sim, ...trace, ...source, ...headings.map(h => h.name), ...selected, ...output, ...items.filter(row => sandbox || !row.el.matches("[data-code-fold]")).map(row => row.name)])];
    return { ok: true, message: "Visible headings and controls", controls: names.slice(0, 55) };
  }
  if (input.action === "scroll") {
    const scrollable = Array.from(doc.querySelectorAll<HTMLElement>('main,section,[data-radix-scroll-area-viewport],div'))
      .slice(0,1200).filter(el => el.scrollHeight > el.clientHeight && el.clientHeight && /auto|scroll/.test(view.getComputedStyle(el).overflowY))
      .sort((a,b) => b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight);
    const area = scrollable[0] || doc.scrollingElement;
    if (!area) return fail("No scroll area here.");
    const start = area.scrollTop;
    area.scrollBy({ top: (input.value === "up" ? -1 : 1)*area.clientHeight*0.74, behavior: "instant" });
    return area.scrollTop === start ? fail("Already at the edge.") : { ok: true, message: "Scrolled." };
  }
  const target = clean(input.target).toLowerCase();
  if (!target) return fail("Choose a visible control.");
  const pointing = input.action === "point" || input.action === "highlight";
  let matches = items.filter(row => row.name.toLowerCase() === target);
  // An empty page may offer both a plus icon and the same action as a
  // labelled button. For a pointer, prefer the single readable caption.
  // Clicks and form actions still require an unambiguous target.
  if (pointing && matches.length > 1) {
    const labelled = matches.filter(row => clean(row.el.innerText).toLowerCase() === target);
    if (labelled.length === 1) matches = labelled;
  }
  if (!matches.length && !sandbox && /^(calendar|board|list|grid)$/.test(target))
    matches = items.filter(row => row.name.toLowerCase() === target + " view");
  if (!matches.length && pointing && !sandbox) {
    // Use a line number rather than sending source content back into chat.
    const number = /^(?:line\s*[:#]?\s*|l|#)?(\d{1,6})$/.exec(target)?.[1];
    if (number) matches = Array.from(scope.querySelectorAll<HTMLElement>("[data-line]"))
      .filter(el => el.dataset.line === number && visible(el)).map(el => ({ el, name: target }));
  }
  if (!matches.length && pointing) {
    const text = candidates("h1,h2,h3,h4,li,p,span,td,th,label,pre,code,figcaption,strong");
    matches = text.filter(row => row.name.toLowerCase() === target);
    if (!matches.length) matches = text.filter(row => row.name.toLowerCase().includes(target));
    matches = matches.filter(row => !matches.some(other => row !== other && row.el.contains(other.el)));
  }
  if (matches.length !== 1) return fail(matches.length ? "Several items match. Ask which one." : "That label is unavailable here.");
  const { el, name } = matches[0];
  if (!commit) el.scrollIntoView({ behavior: "instant", block: !sandbox && el.dataset?.line ? "center" : "nearest", inline: "nearest" });
  const { x, y, width, height } = el.getBoundingClientRect();
  const box = { x, y, width, height };
  if (!width || !height) return fail("The item is no longer visible.");
  if (pointing || !commit) return { ok: true, message: "Indicated " + name, box };
  if (!el.contains(doc.elementFromPoint(x + width/2, y + height/2))) return fail("This control is covered or moved.");
  if (el.matches(":disabled,[aria-disabled=true]") || el.closest('[aria-disabled=true]')) return fail("This control is disabled.");
  const guarded = /\b(delete|remove|buy|pay|transfer|deposit|withdraw|charge|confirm|approve|invite|install|join|publish|share|send|upload|download|grant|allow|connect|sign|log|disconnect|revoke|restore|export|billing|permission|record|camera|microphone|save|accept|subscribe|upgrade|authorize|execute|run|submit|reset)\b/i;
  const manual = () => fail("I pointed it out. This control needs your own click or the dedicated tool.");
  const virtual = !sandbox && !!el.closest('.design-studio [data-commons-bench="virtual"]') && el.tagName === "BUTTON" &&
    /^(Run simulation|Stop simulation|Arm|Disarm|Target|Grip|Lift|Lower|Release|Kick|Wave)$/.test(name);
  // Only the built-in geometry buttons can insert a camera model. Media
  // permissions, user-defined labels and sandbox controls remain guarded.
  const cameraModel = !sandbox && input.action === "click" &&
    /^(Camera Module 3|Pi camera and orientation|Camera and four servos)$/.test(name) &&
    el.matches('.wire-library button[data-commons-module="catalog"]');
  const trace = !sandbox && el.tagName === "SELECT" &&
    (name === "Component category" && !!el.closest(".wire-library") || !!el.closest(".design-studio") &&
    ["Add part","Wiring focus","Test channel","Actuator drive","Cable","Test joint","Section axis","Trace connections","Select shape","Joint","Camera view","Print volume","Print colors"].includes(name));
  if ((guarded.test(name) && !virtual && !trace && !cameraModel) || el.closest('form') && !el.matches('input[type=search]')) return manual();
  if (input.action === "click") {
    const link = el.closest("a");
    if (link) {
      if (sandbox || link.target && link.target !== "_self" || link.hasAttribute("download")) return manual();
      const url = new URL(link.href, doc.baseURI);
      if (url.origin !== view.location.origin || url.search || !/^\/(?:studio\/(?:agents|tasks|customize|tools|skills)|library|projects|spaces|knowledge|usage|apps)(?:\/[a-zA-Z0-9_-]+)?\/?$/.test(url.pathname)) return manual();
    } else if (!sandbox && !virtual && !el.matches('summary,[role=tab],[aria-expanded],[aria-haspopup],[data-commons-details]') &&
        !/^(preview|source|code|notes|files|overview|activity|back|next|previous|details|list|grid|(?:calendar|board|list|grid) view|view options|all tasks|active|search agents|close search|zoom in|zoom out|show (?:source|preview|pages|slides|more)|hide pages|history|creative tools|close|search|filter|filters|expand|collapse|interact|settings|personalization)$/i.test(name)) return manual();
    if (el.matches('input,textarea,select') && !el.matches('input[type=checkbox],input[type=radio]')) return manual();
    el.click();
    return { ok: true, message: "Clicked " + name + ". Inspect the result before reporting any change." };
  }
  const value = input.value;
  if (typeof value !== "string" || value.length > 600 || sensitive.test(value) || /\d{12}/.test(value)) return manual();
  if (!sandbox && input.action === "fill" && el.matches('.design-studio .design-trace input[type=number][data-study-input]') && /^-?\d{1,10}(\.\d{1,9})?$/.test(value)) {
    const field = el as HTMLInputElement;
    if (!field.min || !field.max || Number(value)<Number(field.min) || Number(value)>Number(field.max)) return fail("Outside the study range.");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")?.set?.call(el,value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return {ok:true, message:name + " set to " + field.value};
  }
  if (!sandbox && input.action === "fill" && el.matches('.design-studio .design-trace input[type=range]') &&
      (["Section depth","Shell opacity","Exploded distance","Joint angle","Test angle"].includes(name)||el.hasAttribute("data-mechanism-control")) && /^-?\d{1,3}(\.\d{1,2})?$/.test(value)) {
    const slider = el as HTMLInputElement;
    if (Number(value) < Number(slider.min) || Number(value) > Number(slider.max)) return fail("Outside the slider range.");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el,value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return { ok: true, message: name + " set to " + slider.value };
  }
  if (input.action === "select" && (sandbox || trace) && el.tagName === "SELECT") {
    const field = el as HTMLSelectElement;
    const option = Array.from(field.options).find(o => !o.disabled && clean(o.textContent) === value);
    if (!option) {
      if(trace){
        const options=Array.from(field.options).map(o=>clean(o.textContent)).filter(o=>o&&o.length<=90&&!sensitive.test(o)&&!/[0-9]{12}/.test(o))
        const fragments=value.toLowerCase().split(/[^a-z0-9]+/).filter(t=>t.length>1)
        const near=options.filter(o=>fragments.some(t=>o.toLowerCase().includes(t))).slice(0,8)
        return fail("Choose an exact option. "+(near.length?near:options.slice(0,6)).join(", "))
      }
      return fail("No matching option.");
    }
    field.value = option.value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: field.value === option.value, message: "Selected " + option.label.slice(0,80) };
  }
  if (input.action === "fill" && el.matches("input:not([type]),input[type=text],input[type=search],textarea") &&
      (sandbox || /search|filter/i.test(name)) && !el.matches("[readonly]")) {
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    if (!set) return manual();
    set.call(el,value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return { ok: (el as HTMLInputElement).value === value, message: "Entered text in " + name };
  }
  return manual();
}

// Run only inside script-only srcDoc. Use a per-operation MessagePort, no
// parent credentials, cross-origin DOM access or changes to sandbox flags.
export function assistPreview(html: string) {
  if (typeof window === "undefined") return html;
  const bridge = `<script>(()=>{const operate=${operate.toString()};window.addEventListener("message",e=>{
    if((e.source!==parent&&e.source!==top)||e.origin!==${JSON.stringify(window.location.origin)}||e.data?.kind!=="commons:surface"||!e.ports[0])return;
    const result=operate(document,e.data.input,e.data.commit,true);
    e.ports[0].postMessage({...result,w:innerWidth,h:innerHeight});
    e.ports[0].close();
  });})();</script>`;
  return /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, head => head + bridge) : bridge + html;
}

export function previewAction(frame: HTMLIFrameElement, input: ScreenAction, commit: boolean): Promise<Surface> {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = (s: Surface) => { clearTimeout(timer); port1.close(); resolve(s); };
    const timer = window.setTimeout(() => finish({ ok: false, message: "The app didn’t respond." }), 1600);
    port1.onmessage = ({data}) => {
      if (typeof data?.ok !== "boolean" || typeof data.message !== "string") return;
      const rect = frame.getBoundingClientRect();
      const sx = rect.width/data.w, sy = rect.height/data.h;
      const b = data.box;
      const box = b && [b.x,b.y,b.width,b.height,sx,sy].every(Number.isFinite) && b.x>=0 && b.y>=0 &&
        b.x+b.width <= data.w+1 && b.y+b.height <= data.h+1 && b.width>0 && b.height>0
        ? { x: rect.x+b.x*sx, y: rect.y+b.y*sy, width: b.width*sx, height: b.height*sy } : undefined;
      const controls = Array.isArray(data.controls)
        ? data.controls.filter((s: unknown) => typeof s === "string" && s.length <= 120).slice(0,55) : [];
      finish({ ok: data.ok, message: data.message.slice(0,230), controls, box });
    };
    const command = { action: input.action, target: input.target,
      value: input.action === "scroll" || (commit && ["fill","select"].includes(input.action)) ? input.value : undefined };
    frame.contentWindow?.postMessage({ kind: "commons:surface", input: command, commit }, "*", [port2]);
  });
}
