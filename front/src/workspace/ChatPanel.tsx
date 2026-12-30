import { ArrowUp, FileText, Folder, Library, Paperclip, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "../components/Dialog";
import { FileChoices, LibraryChoices } from "../components/Files";
import { Menu } from "../components/Menu";
import { projectSlots, snapshot, type Attachment, type Conversation, type Draft, type Project, type ResourceLibraries } from "../types/workspace";

const robot = `${import.meta.env.BASE_URL}glade-robot.webp`;

export function Welcome({ username, onCreate, onLibrary }: {
  username: string;
  onCreate: () => void;
  onLibrary: () => void;
}) {
  return (
    <section className="ws-hero ws-welcome">
      <img className="ws-robot" alt="" src={robot} />
      <h1>欢迎使用 GLADE，{username}</h1>
      <p>创建项目，集中管理会话、资料和设计清单。</p>
      <div className="ws-row">
        <button className="ws-primary" onClick={onCreate}><Plus />新建项目</button>
        <button className="ws-outline" onClick={onLibrary}><Library />资料库</button>
      </div>
    </section>
  );
}

function History({ chat }: { chat: Conversation }) {
  const [count, setCount] = useState(40);
  const ref = useRef<HTMLDivElement>(null);
  const previousHeight = useRef(0);
  useLayoutEffect(() => {
    const list = ref.current!;
    list.scrollTop = list.scrollHeight - previousHeight.current;
    previousHeight.current = 0;
  }, [chat.messages.length, count]);

  return (
    <div className="ws-history" ref={ref}>
      <div className="ws-thread">
        {count < chat.messages.length && (
          <button className="ws-outline" onClick={() => {
            previousHeight.current = ref.current!.scrollHeight;
            setCount(count + 40);
          }}>显示更早的消息</button>
        )}
        {chat.messages.slice(-count).map((message) => (
          <div className="ws-message" key={message.id}>
            {message.attachments.map((item, index) => (
              <div className="ws-row" key={index}><FileText /><span className="ws-cut" title={item.name}>{item.name}</span></div>
            ))}
            {message.text && <p>{message.text}</p>}
          </div>
        ))}
        <p className="ws-offline" role="status">智能体服务暂未接入，消息仅在当前页面显示。</p>
      </div>
    </div>
  );
}

export function ChatPanel({ project, libraries, chat, draft, onDraft, onSend }: {
  project: Project;
  libraries: ResourceLibraries;
  chat?: Conversation;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onSend: () => void;
}) {
  const [source, setSource] = useState<"library" | "project" | null>(null);
  const local = useRef<HTMLInputElement>(null);
  const files = project.files;
  const text = useRef<HTMLTextAreaElement>(null);
  const ready = !!draft.text.trim() || draft.attachments.length > 0;
  useLayoutEffect(() => {
    const input = text.current!;
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }, [draft.text, chat?.id]);

  function attach(items: Attachment[]) {
    onDraft({ ...draft, attachments: [...draft.attachments, ...items.map(snapshot)] });
    setSource(null);
  }

  function send() {
    if (!ready) return;
    onSend();
    text.current?.focus();
  }

  return (
    <section className={chat ? "ws-chat" : "ws-hero"}>
      {chat ? <History key={chat.id} chat={chat} /> : (
        <>
          <img alt="" className="ws-robot" src={robot} />
          <h1>在「{project.name}」中开始新会话</h1>
        </>
      )}
      <div className="ws-composer">
        {draft.attachments.length > 0 && (
          <div className="ws-chips">
            {draft.attachments.map((item, index) => (
              <button key={index} title={item.name} aria-label={"移除附件 " + item.name}
                onClick={() => onDraft({ ...draft, attachments: draft.attachments.filter((_, i) => i !== index) })}>
                <Paperclip /><span className="ws-cut">{item.name}</span><X />
              </button>
            ))}
          </div>
        )}
        <textarea rows={1} ref={text} aria-label="输入消息" placeholder={chat ? "继续提问…" : "给 GLADE 发消息…"}
          value={draft.text} onChange={(event) => onDraft({ ...draft, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (!event.repeat) send();
          }} />
        <div className="ws-row ws-spread">
          <input type="file" hidden multiple ref={local} aria-label="本地附件" onChange={(event) => {
            attach(Array.from(event.target.files ?? [], (file) => ({ file, name: file.name })));
            event.target.value = "";
          }} />
          <Menu label="添加附件" trigger={<Plus />} className="ws-attach">
            <button disabled={!files} title={files ? undefined : "暂时无法读取已保存的项目资料"}
              onClick={() => setSource("project")}><Folder />引用项目资料</button>
            <button onClick={() => setSource("library")}><Library />从资料库选择</button>
            <button onClick={() => local.current?.click()}><Paperclip />本地附件</button>
          </Menu>
          <button className="ws-send" disabled={!ready} aria-label="发送消息" onClick={send}><ArrowUp /></button>
        </div>
      </div>
      {source && (
        <Dialog title={source === "library" ? "从资料库选择" : "选择项目资料"} onClose={() => setSource(null)}>
          {source === "library" ? (
            <LibraryChoices libraries={libraries} onChoose={(item) => attach([item])} />
          ) : (
            files && <FileChoices items={projectSlots.map((slot) => files[slot])} onChoose={(item) => attach([item])} />
          )}
        </Dialog>
      )}
    </section>
  );
}
