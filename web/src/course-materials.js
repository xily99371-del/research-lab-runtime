import {LESSONS} from './lessons.js';
import {ADVANCED_LESSONS} from './advanced-lessons.js';
import {REMAINING_LESSONS} from './remaining-lessons.js';
import {ROS_MIDDLEWARE_LESSON} from './ros-middleware-lesson.js';
import {LEGACY_LESSON_FORMULAS} from './lesson-formulas.js';
export {PRACTICE_LADDERS} from './guided/practice-ladders.js';
export {INTERVIEW_BANK} from './guided/interview-bank.js';
export {DERIVATION_LABS} from './guided/derivation-labs.js';
export {EXPERIMENT_PACKS} from './guided/experiment-packs.js';
export {RESEARCH_SOURCE_MAP} from './guided/research-source-map.js';

export const lessons={...LESSONS,...ADVANCED_LESSONS,...REMAINING_LESSONS,...ROS_MIDDLEWARE_LESSON};
for (const [id,lesson] of Object.entries(lessons)) lesson.formula ||= LEGACY_LESSON_FORMULAS[id];
