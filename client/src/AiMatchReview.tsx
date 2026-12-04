import { useEffect, useRef, useState } from "react";

interface Props {
  roomCode: string;
  matchId: string;
  expiresAt: number;
}

export default function AiMatchReview({
  roomCode,
  matchId,
  expiresAt,
}: Props) {
  const [review, setReview] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, []);

  async function requestReview() {
    if (activeRequest.current || review) return;

    const token = sessionStorage.getItem("ghostWriterSessionToken");

    if (!token) {
      setError("Your player session is missing.");
      return;
    }

    if (Date.now() >= expiresAt) {
      setError("The results period has ended.");
      return;
    }

    const controller = new AbortController();
    activeRequest.current = controller;

    setLoading(true);
    setError("");

    const timeout = window.setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch(
        `/rooms/${encodeURIComponent(roomCode)}/ai-review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ matchId }),
          signal: controller.signal,
        },
      );

      const data = (await response.json()) as {
        matchId?: string;
        review?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || "Could not generate a review.");
      }

      if (
        data.matchId !== matchId ||
        typeof data.review !== "string" ||
        !data.review.trim()
      ) {
        throw new Error("The server returned an invalid review.");
      }

      if (
        activeRequest.current === controller &&
        Date.now() < expiresAt
      ) {
        setReview(data.review);
      }
    } catch (cause) {
      if (activeRequest.current === controller) {
        setError(
          controller.signal.aborted
            ? "The review request timed out."
            : cause instanceof Error
              ? cause.message
              : "Could not reach the game server.",
        );
      }
    } finally {
      window.clearTimeout(timeout);

      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <section aria-label="AI match review" aria-busy={loading}>
      <h2>AI Match Review</h2>

      <p>
        Get a recap and practice suggestions based on this match’s
        recorded statistics. AI advice may be inaccurate.
      </p>

      <button
        type="button"
        className="action-button primary-button"
        onClick={() => void requestReview()}
        disabled={loading || Boolean(review) || Date.now() >= expiresAt}
      >
        {loading
          ? "GENERATING REVIEW…"
          : review
            ? "REVIEW READY"
            : "GENERATE AI REVIEW"}
      </button>

      {loading && (
        <p role="status">Preparing your review. This may take a moment.</p>
      )}

      {error && <p role="alert">{error}</p>}

      {review && (
        <div
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            marginTop: "1rem",
            lineHeight: 1.7,
          }}
        >
          {review}
        </div>
      )}
    </section>
  );
}