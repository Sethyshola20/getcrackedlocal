import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { APP_TITLE, examTitle, isExpired, remainingSeconds } from "./model";
import { markExamExpired, readExam } from "./storage";

/**
 * Ticks the exam countdown in the tab title while an exam session is active
 * and jumps to the session-complete flow when the clock runs out. Mounted at
 * the route root so the clock survives navigation between questions; it owns
 * document.title only while an exam is live and always restores the app title
 * on expiry, completion or unmount.
 */
export function ExamWatch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const deadline = readExam()?.deadline;
  useEffect(() => {
    const exam = readExam();
    if (!exam || exam.expired || pathname === "/session/complete") return;
    const tick = () => {
      if (isExpired(exam.deadline, Date.now())) {
        markExamExpired();
        document.title = APP_TITLE;
        navigate("/session/complete");
        return;
      }
      document.title = examTitle(remainingSeconds(exam.deadline, Date.now()));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      clearInterval(timer);
      document.title = APP_TITLE;
    };
  }, [deadline, pathname, navigate]);
  return null;
}
