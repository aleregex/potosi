import { answerInApp } from "@/services/sponsor/in-app";

export function GET(request: Request): Promise<Response> {
  return answerInApp(request, "/health");
}
