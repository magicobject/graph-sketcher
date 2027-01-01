// The way to the courses (spec 4.1): the one link out of the app. The build also reads this, for the page shown when
// JavaScript is off.
import { element } from '../draw/element.ts';

export const COURSES_ADDRESS = 'https://mathscourses.uk/courses/';
export const COURSES_WORDS = 'Free maths courses (new tab)';
/** A new tab, so that the graph is not lost, and nothing about it is passed on. */
export const COURSES_ATTRIBUTES = { class: 'courses-link', href: COURSES_ADDRESS, target: '_blank', rel: 'noopener noreferrer' } as const;

export const coursesLink = (): HTMLAnchorElement => element('a', COURSES_ATTRIBUTES, [COURSES_WORDS]);
