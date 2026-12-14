"use client";

import { appAlert, appConfirm, appPrompt } from "@/components/app-dialogs";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  ListTodo,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface LeadTask {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  priority: string;
  status: string;
  completedAt: string | null;
  createdAt: string;
}

const PRIORITY_CLASS: Record<string, string> = {
  high: "bg-red-500/10 text-red-700 border-red-500/30 dark:text-red-300",
  normal: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-300",
  low: "bg-muted text-muted-foreground",
};

function sortTasks(tasks: LeadTask[]): LeadTask[] {
  const rank = (task: LeadTask) => (task.status === "open" ? 0 : task.status === "canceled" ? 2 : 1);
  return [...tasks].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.dueAt && b.dueAt) return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
    if (a.dueAt) return -1;
    if (b.dueAt) return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function LeadTasks({ leadId }: { leadId: string }) {
  const [tasks, setTasks] = useState<LeadTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [priority, setPriority] = useState("normal");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/leads/${leadId}/tasks`);
      if (res.ok) {
        const json = await res.json();
        setTasks(Array.isArray(json?.data) ? json.data : []);
      }
    } catch {
      // Keep the last list; the composer still shows an error on save.
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    load();
  }, [load]);

  const addTask = async () => {
    const value = title.trim();
    if (!value) {
      toast.error("What needs doing?");
      return;
    }
    setAdding(true);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: value,
          dueAt: dueAt || null,
          priority,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Could not add the task");
      setTasks((prev) => sortTasks([data, ...prev]));
      setTitle("");
      setDueAt("");
      setPriority("normal");
      toast.success("Task added");
    } catch (err: any) {
      toast.error(err?.message || "Could not add the task");
    } finally {
      setAdding(false);
    }
  };

  const toggleTask = async (task: LeadTask) => {
    const nextStatus = task.status === "done" ? "open" : "done";
    setBusyId(task.id);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || "Could not update the task");
      setTasks((prev) => sortTasks(prev.map((item) => (item.id === task.id ? data : item))));
    } catch (err: any) {
      toast.error(err?.message || "Could not update the task");
    } finally {
      setBusyId(null);
    }
  };

  const deleteTask = async (task: LeadTask) => {
    if (!await appConfirm(`Delete task “${task.title}”?`)) return;
    setBusyId(task.id);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}/tasks/${task.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error?.message || "Could not delete the task");
      }
      setTasks((prev) => prev.filter((item) => item.id !== task.id));
      toast.success("Task deleted");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete the task");
    } finally {
      setBusyId(null);
    }
  };

  const openCount = tasks.filter((task) => task.status === "open").length;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <ListTodo className="h-5 w-5 text-primary" /> Tasks
          {openCount > 0 && (
            <Badge variant="secondary" className="ml-1 text-xs">
              {openCount} open
            </Badge>
          )}
        </CardTitle>
        <CardDescription>Reminders for you and your team — separate from AI email follow-ups.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2 rounded-lg border border-dashed border-border bg-muted/20 p-3">
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Call about the proposal"
            maxLength={300}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                addTask();
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              className="h-8 w-auto"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              aria-label="Due date"
            />
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger className="h-8 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              className="ml-auto"
              onClick={addTask}
              disabled={adding || !title.trim()}
            >
              {adding ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="mr-1.5 h-3.5 w-3.5" />
              )}
              Add
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-4 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : tasks.length === 0 ? (
          <p className="py-2 text-center text-sm text-muted-foreground">
            No tasks yet. Add the next thing you need to do.
          </p>
        ) : (
          <ul className="space-y-2">
            {tasks.map((task) => {
              const overdue =
                task.status === "open" &&
                task.dueAt &&
                new Date(task.dueAt).getTime() < Date.now();
              return (
                <li
                  key={task.id}
                  className={cn(
                    "flex items-start gap-2 rounded-md border border-border p-2",
                    task.status === "done" && "opacity-60"
                  )}
                >
                  <button
                    type="button"
                    className="mt-0.5 text-muted-foreground hover:text-primary disabled:opacity-50"
                    onClick={() => toggleTask(task)}
                    disabled={busyId === task.id}
                    title={task.status === "done" ? "Reopen task" : "Mark task done"}
                    aria-label={task.status === "done" ? "Reopen task" : "Mark task done"}
                  >
                    {busyId === task.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : task.status === "done" ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "text-sm font-medium break-words",
                        task.status === "done" && "line-through"
                      )}
                    >
                      {task.title}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <Badge variant="outline" className={cn("text-[10px]", PRIORITY_CLASS[task.priority])}>
                        {task.priority}
                      </Badge>
                      {task.dueAt && (
                        <span className={cn("inline-flex items-center gap-1", overdue && "text-destructive")}>
                          <CalendarClock className="h-3 w-3" />
                          {new Date(task.dueAt).toLocaleDateString()}
                          {overdue ? " · overdue" : ""}
                        </span>
                      )}
                      {task.status === "done" && task.completedAt && (
                        <span>done {new Date(task.completedAt).toLocaleDateString()}</span>
                      )}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => deleteTask(task)}
                    disabled={busyId === task.id}
                    title="Delete task"
                    aria-label={`Delete task ${task.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
