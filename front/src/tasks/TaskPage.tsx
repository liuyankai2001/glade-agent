import {
  ArrowLeft, Bot, ChevronLeft, ChevronRight, CircleAlert, CircleCheck,
  CircleX, Clock3, FileText, Inbox, Layers, Library, ListChecks, LoaderCircle, RefreshCw, UserRound,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import { Shell, type Account } from "../components/Shell";
import { libraryUrl } from "../router";
import { cancelTask, duration, getTask, isActive, listTasks, taskLabels, taskUrl, type TaskList, type TaskSummary } from "./tasks";
import "./tasks.css";

type ApiFetch = Account["apiFetch"];
const pollMs = 10_000;
const icons = { queued: Clock3, running: LoaderCircle, succeeded: CircleCheck, failed: CircleAlert, cancelled: CircleX };
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

function Status({ status }: { status: TaskSummary["status"] }) {
  const Icon = icons[status];
  return <span className={"task-status is-" + status}><Icon aria-hidden />{taskLabels[status]}</span>;
}

function Source({ source }: { source: TaskSummary["source"] }) {
  const agent = source === "agent";
  return <span className="task-source">{agent ? <Bot /> : <UserRound />}{agent ? "智能体" : "手动创建"}</span>;
}

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>;
}

// 同一时刻只查一个视图。请求完成后再计时，避免慢请求叠加。
function useTaskQuery<T>(load: (signal: AbortSignal) => Promise<T>, active: (data: T) => boolean, paused = false) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(0);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (paused) return;
    let timer: number;
    let request: AbortController | undefined;

    async function read() {
      const controller = new AbortController();
      request = controller;
      setBusy(true);
      try {
        const result = await load(controller.signal);
        if (controller.signal.aborted) return;
        setData(result);
        setUpdated(Date.now());
        setError("");
        if (active(result)) timer = window.setTimeout(read, pollMs);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "暂时无法获取任务。");
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }

    function stop() {
      window.clearTimeout(timer);
      request?.abort();
    }
    function sync() {
      stop();
      if (!document.hidden) timer = window.setTimeout(read, 0);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [load, active, paused, revision]);

  return { data, setData, error, busy, updated, refresh: () => setRevision((n) => n + 1) };
}

function TaskError({ message, retry, busy }: { message: string; retry: () => void; busy: boolean }) {
  return (
    <div className="task-error" role="alert">
      <CircleAlert /><span>{message}</span>
      <button className="task-link" disabled={busy} onClick={retry}>重试</button>
    </div>
  );
}

function hasActive(page: TaskList) {
  return page.items.some(isActive);
}

function TaskRows({ apiFetch, page, paused }: { apiFetch: ApiFetch; page: number; paused: boolean }) {
  const load = useCallback((signal: AbortSignal) => listTasks(apiFetch, page, signal), [apiFetch, page]);
  const { data, error, busy, updated, refresh } = useTaskQuery(load, hasActive, paused);
  const navigate = useNavigate();
  const pages = data ? Math.ceil(data.total / data.page_size) : 0;

  return (
    <section className="task-page" aria-labelledby="task-title">
      <div className="task-heading">
        <div className="ws-row">
          <h1 id="task-title">我的任务</h1>
          {data && <small>共 {data.total} 项</small>}
        </div>
        <div className="ws-row task-controls">
          {data && !error && hasActive(data) && <small className="task-auto">每 10 秒更新</small>}
          <button type="button" className="ws-outline" onClick={refresh} disabled={busy}>
            <RefreshCw className={busy ? "task-spin" : ""} />刷新
          </button>
        </div>
      </div>

      {error && <TaskError message={error} retry={refresh} busy={busy} />}
      {!data && !error && !paused && <div className="ws-empty" role="status">正在读取任务…</div>}
      {data && !data.items.length && (
        <div className="ws-empty task-empty">
          <Inbox />
          {page > 1 ? <>
            <strong>当前页没有任务</strong>
            <button className="ws-outline" onClick={() => navigate(taskUrl())}>返回第一页</button>
          </> : <>
            <strong>还没有任务</strong>
            <p>从资料库提交模型构建后，可以在这里查看进度。</p>
            <button className="ws-primary" onClick={() => navigate(libraryUrl())}><Library />前往资料库</button>
          </>}
        </div>
      )}
      {data && data.items.length > 0 && <>
        <div className="task-scroll">
          <div className="task-grid task-columns" aria-hidden="true">
            <span>任务</span><span>状态</span><span>来源</span><span>提交时间</span><span>运行用时</span>
          </div>
          <ul className="task-list">
            {data.items.map((item) => (
              <li key={item.id}>
                <Link className="task-grid task-row" to={taskUrl(item.id, page)} state={{ fromTaskList: true }}>
                  <span className="ws-row task-name">
                    <span className="task-symbol"><Layers /></span>
                    <span className="ws-copy">
                      <strong>{item.title}</strong><small>#{item.id}</small>
                    </span>
                  </span>
                  <Status status={item.status} />
                  <Source source={item.source} />
                  <Timestamp value={item.created_at} />
                  <span className="task-duration">{duration(item, updated)}</span>
                  <ChevronRight className="task-arrow" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="task-pager">
          <small>{error ? "上次成功更新" : "更新于"} {new Date(updated).toLocaleTimeString("zh-CN", { hour12: false })}</small>
          <nav className="ws-row" aria-label="任务分页">
            <button className="ws-icon" aria-label="上一页" disabled={page <= 1}
              onClick={() => navigate(taskUrl(undefined, page - 1))}><ChevronLeft /></button>
            <span>第 {page} / {pages} 页</span>
            <button className="ws-icon" aria-label="下一页" disabled={page >= pages}
              onClick={() => navigate(taskUrl(undefined, page + 1))}><ChevronRight /></button>
          </nav>
        </div>
      </>}
    </section>
  );
}

export function TaskDrawer({ id, apiFetch, onClose }: { id: string; apiFetch: ApiFetch; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [alreadyEnded, setAlreadyEnded] = useState(false);
  const load = useCallback((signal: AbortSignal) => getTask(apiFetch, id, signal), [apiFetch, id]);
  // 确认期间暂停轮询。弹窗关闭后重新查询结束时间、结果或失败原因。
  const { data, setData, error, busy, updated, refresh } = useTaskQuery(load, isActive, confirming);

  async function confirmCancel(signal: AbortSignal) {
    const status = await cancelTask(apiFetch, id, signal);
    if (signal.aborted) return;
    setData((task) => task && { ...task, status });
    setAlreadyEnded(status !== "cancelled");
    setConfirming(false);
  }

  return (
    <Dialog variant="drawer" title="任务详情" onClose={onClose}>
      <div className="task-detail">
        {error && <TaskError message={error} retry={refresh} busy={busy} />}
        {!data && !error && <p className="ws-hint" role="status">正在读取任务…</p>}
        {data && <>
          <div className="task-detail-heading">
            <div className="ws-row ws-spread" aria-live="polite"><small>任务 #{data.id}</small><Status status={data.status} /></div>
            <h3>{data.model_name || data.title}</h3>
            <div className="ws-row">{data.model_name && <span>{data.title}</span>}<Source source={data.source} /></div>
          </div>
          <dl className="task-times">
            <dt>提交时间</dt><dd><Timestamp value={data.created_at} /></dd>
            <dt>开始时间</dt><dd>{data.started_at ? <Timestamp value={data.started_at} /> : data.status === "queued" ? "尚未开始" : "—"}</dd>
            <dt>结束时间</dt><dd>{data.finished_at ? <Timestamp value={data.finished_at} /> : "—"}</dd>
            <dt>运行用时</dt><dd>{duration(data, updated)}</dd>
          </dl>
          {data.status === "failed" && (
            <div className="task-failure"><strong>失败原因</strong><p>{data.error_message || "没有可用的错误信息。"}</p></div>
          )}
          {data.status === "succeeded" && data.artifacts.length > 0 && (
            <section className="task-files">
              <strong>任务产物</strong>
              {data.artifacts.map((file, i) => (
                <p className="ws-row" key={i}><FileText />{file.filename}</p>
              ))}
            </section>
          )}
          {data.status === "cancelled" && (
            <p className="ws-hint" role="status">
              {data.started_at ? "任务已取消。计算可能继续，结果不会发布。" : "任务已取消，已停止排队。"}
            </p>
          )}
          {alreadyEnded && <p className="ws-hint" role="status">确认取消时任务已结束，已保留原状态。</p>}
          <div className="ws-row ws-spread task-detail-footer">
            <small>{isActive(data) && !error ? "每 10 秒更新" : "更新于 " + new Date(updated).toLocaleTimeString("zh-CN", { hour12: false })}</small>
            <div className="ws-row">
              {isActive(data) && !error && (
                <button className="ws-outline ws-danger" type="button" onClick={() => setConfirming(true)} disabled={busy}>
                  <CircleX />取消任务
                </button>
              )}
              <button className="ws-outline" type="button" onClick={refresh} disabled={busy}>
                <RefreshCw className={busy ? "task-spin" : ""} />刷新
              </button>
            </div>
          </div>
        </>}
      </div>
      {confirming && data && (
        <ConfirmDialog title="取消任务？" dismissLabel="暂不取消" confirmLabel="确认取消" pendingLabel="正在取消…"
          onConfirm={confirmCancel} onClose={() => setConfirming(false)}>
          <div className="task-cancel-info">
            <strong>{data.model_name || data.title}</strong>
            <small>任务 #{data.id}</small>
            <p className="ws-hint">
              {data.status === "queued"
                ? "取消后将停止排队。若计算已开始，结果也不会发布。"
                : "取消后计算可能继续，但结果不会发布。"}
            </p>
          </div>
        </ConfirmDialog>
      )}
    </Dialog>
  );
}

export function TaskPage({ account }: { account: Account }) {
  const { taskId } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const n = Number(params.get("page"));
  const page = Number.isSafeInteger(n) && n > 0 ? n : 1;

  function close() {
    if (location.state?.fromTaskList) void navigate(-1);
    else void navigate(taskUrl(undefined, page), { replace: true });
  }
  return (
    <div className="glade task-workspace">
      <Shell account={account} breadcrumb={<><ListChecks />任务记录</>}
        actions={<small className="ws-row"><Clock3 />按提交时间倒序</small>}
        footerNote="任务记录保存在你的账号下，离开页面不会中断执行。"
        navigation={(hide) => <>
          <button className="ws-nav-link" onClick={() => navigate("/")}><ArrowLeft />返回首页</button>
          <button className="ws-nav-link" onClick={() => navigate(libraryUrl())}><Library />资料库</button>
          <button className="ws-nav-link" aria-current="page" onClick={() => { hide(); void navigate(taskUrl()); }}>
            <ListChecks />我的任务
          </button>
        </>}>
        <TaskRows key={page} apiFetch={account.apiFetch} page={page} paused={!!taskId} />
      </Shell>
      {taskId && <TaskDrawer key={taskId} id={taskId} apiFetch={account.apiFetch} onClose={close} />}
    </div>
  );
}
