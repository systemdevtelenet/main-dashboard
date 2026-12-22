import { currentExecutive } from "../../../auth/access";
import { discussionHandler } from "../../../../insights/discussion";

export const maxDuration = 60;
export const POST = discussionHandler(currentExecutive);
