"use client";
import { PlanForm } from "./plan-form";
import { Chat, type ChatProps } from "./chat";

/** Chat riêng ở trang Hôm nay, kèm nút gửi proposal. */
export function HomeChat({ planFor, drive, ...chat }: Omit<ChatProps, "attach" | "projectId" | "taskId"> & { planFor: { id: string; name: string }[]; drive: boolean }) {
  return <Chat {...chat} attach={(close) => planFor.length
    ? <PlanForm projects={planFor} drive={drive} onDone={close} />
    : <div className="card"><p>Bạn cần là Lead của một dự án để lên việc từ proposal. Chưa có dự án thì tạo dự án trước.</p><div className="row"><button type="button" className="btn" onClick={close}>Đóng</button></div></div>} />;
}
