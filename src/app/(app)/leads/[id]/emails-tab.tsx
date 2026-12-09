"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Clock, Edit3, Loader2, Mail, RefreshCw, Send, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmailStatusBadge } from "@/components/status-badge";
import {
  approveEmail,
  rejectEmail,
  updateEmailContent,
  regenerateEmail,
  regenerateAllEmails,
  approveSequence,
  selectVersion,
  scheduleEmail,
  sendEmailNow,
} from "@/app/(app)/emails/actions";
import { pushToApollo } from "@/app/(app)/emails/apollo-actions";

type Email = {
  id: string;
  step: number;
  variant: string;
  purpose: string;
  subject: string;
  body: string;
  status: string;
  approved_at: string | null;
  approved_by: string | null;
  scheduled_at: string | null;
  created_at: string;
  approver: { full_name: string | null } | null;
};

type Version = {
  id: string;
  sequence_email_id: string;
  version: number;
  subject: string;
  body: string;
  source: string;
  feedback: string | null;
  created_at: string;
};

type Sequence = {
  id: string;
  status: string;
  chosen_initial_variant: string | null;
};

export function EmailsTab({
  leadId,
  sequence,
  emails,
  versions,
  hasCompletedResearch,
}: {
  leadId: string;
  sequence: Sequence | null;
  emails: Email[];
  versions: Version[];
  hasCompletedResearch?: boolean;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [regenerateFeedback, setRegenerateFeedback] = useState<Record<string, string>>({});
  const [showRegenerate, setShowRegenerate] = useState<string | null>(null);
  const [expandedVersions, setExpandedVersions] = useState<Set<string>>(new Set());
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  async function handleDraftEmails() {
    setDrafting(true);
    setDraftError(null);
    try {
      const res = await fetch("/api/emails/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDraftError(data.error ?? "Failed to generate emails.");
        return;
      }
      router.refresh();
    } catch {
      setDraftError("Network error — try again.");
    } finally {
      setDrafting(false);
    }
  }

  if (!sequence || emails.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
        <p className="text-sm font-semibold text-foreground">No email sequence yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {hasCompletedResearch
            ? "Research is done but no emails were drafted. You can generate them now."
            : "Emails are generated automatically after research completes."}
        </p>
        {hasCompletedResearch && (
          <div className="mt-4">
            <Button onClick={handleDraftEmails} disabled={drafting}>
              {drafting ? <Loader2 className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
              {drafting ? "Generating emails…" : "Draft emails now"}
            </Button>
            {draftError && (
              <p className="mt-2 text-sm text-destructive">{draftError}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  const step1A = emails.find((e) => e.step === 1 && e.variant === "A");
  const step1B = emails.find((e) => e.step === 1 && e.variant === "B");
  const followUps = emails.filter((e) => e.step > 1).sort((a, b) => a.step - b.step);
  const allDrafts = emails.filter((e) => e.status === "draft");

  const startEdit = (email: Email) => {
    setEditingId(email.id);
    setEditSubject(email.subject);
    setEditBody(email.body);
  };

  const toggleVersions = (emailId: string) => {
    setExpandedVersions((prev) => {
      const next = new Set(prev);
      if (next.has(emailId)) next.delete(emailId);
      else next.add(emailId);
      return next;
    });
  };

  const emailVersions = (emailId: string) =>
    versions.filter((v) => v.sequence_email_id === emailId).sort((a, b) => b.version - a.version);

  const renderEmail = (email: Email, label?: string) => {
    const isEditing = editingId === email.id;
    const evs = emailVersions(email.id);
    const isExpanded = expandedVersions.has(email.id);

    return (
      <Card key={email.id}>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm">
                {label ?? `Email ${email.step}`}
              </CardTitle>
              <EmailStatusBadge status={email.status} />
              {email.variant === "B" && <Badge tone="info">Version B</Badge>}
            </div>
            <div className="flex items-center gap-1">
              {email.status === "draft" && (
                <form action={async (fd: FormData) => { await approveEmail(fd); }}>
                  <input type="hidden" name="email_id" value={email.id} />
                  <input type="hidden" name="lead_id" value={leadId} />
                  <Button type="submit" variant="ghost" size="sm" className="text-success">
                    <Check className="size-3.5" /> Approve
                  </Button>
                </form>
              )}
              {email.status === "approved" && (
                <>
                  <form action={async (fd: FormData) => { await rejectEmail(fd); }}>
                    <input type="hidden" name="email_id" value={email.id} />
                    <input type="hidden" name="lead_id" value={leadId} />
                    <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                      <X className="size-3.5" /> Revoke
                    </Button>
                  </form>
                </>
              )}
              {!isEditing && (
                <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(email)}>
                  <Edit3 className="size-3.5" /> Edit
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowRegenerate(showRegenerate === email.id ? null : email.id)}
              >
                <RefreshCw className="size-3.5" /> Regenerate
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{email.purpose}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {isEditing ? (
            <form action={async (fd: FormData) => {
              await updateEmailContent(fd);
              setEditingId(null);
            }}>
              <input type="hidden" name="email_id" value={email.id} />
              <input type="hidden" name="lead_id" value={leadId} />
              <div className="space-y-2">
                <input
                  name="subject"
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-medium"
                  placeholder="Subject"
                />
                <textarea
                  name="body"
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  rows={8}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  placeholder="Email body"
                />
                <div className="flex gap-2">
                  <Button type="submit" size="sm">Save</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId(null)}>Cancel</Button>
                </div>
              </div>
            </form>
          ) : (
            <>
              <p className="text-sm font-medium text-foreground">Subject: {email.subject}</p>
              <div className="whitespace-pre-wrap text-sm text-foreground">{email.body}</div>
            </>
          )}

          {/* Regenerate panel */}
          {showRegenerate === email.id && (
            <form action={async (fd: FormData) => {
              await regenerateEmail(fd);
              setShowRegenerate(null);
            }} className="rounded-md border border-border bg-muted/50 p-3">
              <input type="hidden" name="email_id" value={email.id} />
              <input type="hidden" name="lead_id" value={leadId} />
              <p className="mb-2 text-xs font-semibold text-muted-foreground">Feedback for Claude (optional)</p>
              <textarea
                name="feedback"
                value={regenerateFeedback[email.id] ?? ""}
                onChange={(e) => setRegenerateFeedback((prev) => ({ ...prev, [email.id]: e.target.value }))}
                rows={3}
                className="mb-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                placeholder="e.g. Make it shorter and mention our Azure expertise"
              />
              <div className="flex gap-2">
                <Button type="submit" size="sm">Regenerate</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowRegenerate(null)}>Cancel</Button>
              </div>
            </form>
          )}

          {/* Send / Schedule (approved emails only) */}
          {(email.status === "approved" || email.status === "scheduled") && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              {/* Send now button */}
              <form action={async (fd: FormData) => {
                const res = await sendEmailNow(fd);
                if (res?.error) {
                  setDraftError(typeof res.error === "string" ? res.error : JSON.stringify(res.error));
                } else {
                  setDraftError(null);
                }
              }}>
                <input type="hidden" name="email_id" value={email.id} />
                <input type="hidden" name="lead_id" value={leadId} />
                <Button type="submit" size="sm">
                  <Send className="size-3.5" /> Send now
                </Button>
              </form>

              {/* Schedule for later */}
              {email.status === "approved" && !email.scheduled_at && (
                <form
                  action={async (fd: FormData) => {
                    const localVal = fd.get("scheduled_at_local") as string;
                    if (localVal) fd.set("scheduled_at", new Date(localVal).toISOString());
                    await scheduleEmail(fd);
                  }}
                  className="flex items-center gap-2"
                >
                  <input type="hidden" name="email_id" value={email.id} />
                  <input type="hidden" name="lead_id" value={leadId} />
                  <input type="hidden" name="scheduled_at" value="" />
                  <Clock className="size-4 text-muted-foreground" />
                  <input
                    type="datetime-local"
                    name="scheduled_at_local"
                    className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                    required
                  />
                  <Button type="submit" size="sm" variant="secondary">Schedule</Button>
                </form>
              )}
            </div>
          )}
          {email.scheduled_at && email.status === "scheduled" && (
            <p className="text-xs text-muted-foreground">
              Scheduled: {new Date(email.scheduled_at).toLocaleString()}
            </p>
          )}
          {email.status === "sent" && (
            <p className="text-xs text-success">Sent ✓</p>
          )}

          {/* Approval info */}
          {email.approved_at && (
            <p className="text-xs text-muted-foreground">
              Approved {email.approver?.full_name ? `by ${email.approver.full_name}` : ""} on{" "}
              {new Date(email.approved_at).toLocaleDateString()}
            </p>
          )}

          {/* Version history */}
          {evs.length > 1 && (
            <div className="border-t border-border pt-2">
              <button
                type="button"
                onClick={() => toggleVersions(email.id)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ChevronDown className={`size-3 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                {evs.length} versions
              </button>
              {isExpanded && (
                <div className="mt-2 space-y-2">
                  {evs.map((v) => (
                    <div key={v.id} className="rounded-md border border-border bg-muted/30 p-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">v{v.version} — {v.source.replace(/_/g, " ")}</span>
                        <span className="text-muted-foreground">{new Date(v.created_at).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 font-medium">{v.subject}</p>
                      <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{v.body}</p>
                      {v.feedback && <p className="mt-1 italic text-muted-foreground">Feedback: {v.feedback}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-5">
      {/* Sequence header with bulk actions */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-foreground">Email sequence</h2>
          {sequence.chosen_initial_variant && (
            <Badge tone="primary">Using Version {sequence.chosen_initial_variant}</Badge>
          )}
        </div>
        <div className="flex gap-2">
          {allDrafts.length > 0 && (
            <form action={async (fd: FormData) => { await approveSequence(fd); }}>
              <input type="hidden" name="sequence_id" value={sequence.id} />
              <input type="hidden" name="lead_id" value={leadId} />
              <Button type="submit" size="sm">
                <Check className="size-3.5" /> Approve all drafts ({allDrafts.length})
              </Button>
            </form>
          )}
          {allDrafts.length === 0 && sequence.status === "draft" && (
            <form action={async (fd: FormData) => {
              const res = await pushToApollo(fd);
              if (res?.error) {
                setDraftError(typeof res.error === "string" ? res.error : JSON.stringify(res.error));
              } else {
                setDraftError(null);
              }
            }}>
              <input type="hidden" name="sequence_id" value={sequence.id} />
              <Button type="submit" size="sm" variant="primary">
                <Send className="size-3.5" /> Send all via Apollo
              </Button>
            </form>
          )}
          {/* Regenerate all emails */}
          <form action={async (fd: FormData) => {
            setDrafting(true);
            setDraftError(null);
            try {
              const res = await regenerateAllEmails(fd);
              if (res?.error) setDraftError(typeof res.error === "string" ? res.error : JSON.stringify(res.error));
            } catch { setDraftError("Regeneration failed."); }
            finally { setDrafting(false); }
          }}>
            <input type="hidden" name="lead_id" value={leadId} />
            <Button type="submit" size="sm" variant="secondary" disabled={drafting}>
              {drafting ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Regenerate all
            </Button>
          </form>
        </div>
      </div>

      {/* Error display */}
      {draftError && (
        <p className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">{draftError}</p>
      )}

      {/* Email 1: Side by side comparison */}
      {step1A && step1B && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Email 1 — Choose a version</h3>
            <div className="flex gap-2">
              <form action={async (fd: FormData) => { await selectVersion(fd); }}>
                <input type="hidden" name="sequence_id" value={sequence.id} />
                <input type="hidden" name="lead_id" value={leadId} />
                <input type="hidden" name="variant" value="A" />
                <Button
                  type="submit"
                  variant={sequence.chosen_initial_variant === "A" ? "primary" : "secondary"}
                  size="sm"
                >
                  Use Version A
                </Button>
              </form>
              <form action={async (fd: FormData) => { await selectVersion(fd); }}>
                <input type="hidden" name="sequence_id" value={sequence.id} />
                <input type="hidden" name="lead_id" value={leadId} />
                <input type="hidden" name="variant" value="B" />
                <Button
                  type="submit"
                  variant={sequence.chosen_initial_variant === "B" ? "primary" : "secondary"}
                  size="sm"
                >
                  Use Version B
                </Button>
              </form>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {renderEmail(step1A, "Version A — Challenge focus")}
            {renderEmail(step1B, "Version B — Growth / case study focus")}
          </div>
        </div>
      )}

      {/* If only version A exists (no B) */}
      {step1A && !step1B && renderEmail(step1A, "Email 1")}

      {/* Follow-up emails */}
      {followUps.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Follow-up emails</h3>
          {followUps.map((email) => renderEmail(email))}
        </div>
      )}
    </div>
  );
}
