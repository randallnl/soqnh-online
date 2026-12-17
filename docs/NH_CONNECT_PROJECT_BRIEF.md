# NH Connect

December 2026 · Strategy and platform objectives

See [NH Queer Connection](NH_QUEER_CONNECTION.md) for the monthly gathering, survey, and pilot plan. See [AGENTS.md](../AGENTS.md) for writing and development guidance.

## Project overview

NH Connect is a statewide digital community hub led by Queerlective, a New Hampshire 501(c)(3) nonprofit focused on queer joy, art, community connection, and social change.

**Primary domain:** weconnectnh.org

Our goal is to build infrastructure that helps New Hampshire residents find one another, discover opportunities in their communities, share resources, and work collaboratively across geographic regions.

We want this infrastructure to be useful to everyday community members as well as artists, organizers, grassroots groups, nonprofits, and other community partners.

The platform is rooted in progressive values and intentionally centers marginalized communities, particularly queer and trans Black, Indigenous, and people of color (QTBIPOC).

### Guiding philosophy

New Hampshire has incredible people doing meaningful work in their communities. However, information is scattered, geographic distance creates barriers, and the way our society is structured can make it easy for people to become isolated.

We want to make it easier for people to build relationships with their communities.

Community infrastructure should support people in discovering opportunities, making connections, and developing their own ideas. Local organizations and communities should retain ownership of their work.

NH Connect should be developed collaboratively and remain responsive to community feedback.

## State of Queer evolution

NH Connect evolved from Queerlective's State of Queer initiative.

State of Queer began as a printed guide documenting LGBTQIA+ affirming organizations, businesses, resources, and community life across New Hampshire. More than 150 organizations were added to the directory.

Going forward, the two brands have distinct purposes:

### State of Queer

- A physical publication celebrating and documenting queer community life in New Hampshire.
- Produced and distributed every other year until demand and funding justify more frequent publication.
- A way to reach people who may not regularly engage with digital platforms.
- A cultural artifact that reflects the people and communities it represents.

### NH Connect

- The year-round digital counterpart to State of Queer.
- A living directory, shared calendar, information hub, and collaboration platform.
- Broader than the original State of Queer directory, while maintaining its commitment to queer and marginalized communities.
- The digital home for NH Queer Connection and potential future affinity gatherings.

## Platform architecture and objectives

NH Connect has two interconnected layers.

### Public-facing platform

Designed for everyday community members looking to discover and participate in community life.

Core functionality includes:

- Searchable organization and resource directory.
- Public community event calendar.
- Organization-controlled profiles.
- Public visibility controls and opt-in directory participation.
- Discovery of community opportunities and calls to action.
- Public landing pages for recurring gatherings and initiatives.
- Community submissions and feedback.

### Private collaboration platform

Designed for approved community partners, organizers, organizations, and coalition members.

Core functionality includes:

- Shared calendars with manual and synchronized events.
- Collaborative project spaces.
- Private coalition spaces.
- Information sharing.
- Organization and member management.
- Tagging and discovery.
- Cross-regional coordination.

The repository is the source of truth for implemented features. These objectives describe the intended platform and should not be interpreted as a directive to rebuild existing functionality.

Do not expose private coalition information, participant information, or unpublished organization profiles through public-facing features.

## Relationship to the LGBTQIA+ Landscape Assessment

NH Connect is a community-facing component of the broader response to New Hampshire's LGBTQIA+ Landscape Assessment.

Reference
[https://docs.google.com/document/d/1918yYetkqDYHSlj5dhrsFSCGzMd_q0toiyMU7jR7Ebs](https://docs.google.com/document/d/1918yYetkqDYHSlj5dhrsFSCGzMd_q0toiyMU7jR7Ebs)

The assessment identified five primary recommendations:

1. Centralized organizing and information sharing.
2. United messaging, diverse strategies.
3. Community building and queer joy as advocacy.
4. Ensuring accessibility of services.
5. Building a bigger advocacy table.

NH Connect helps address these recommendations by making information, community relationships, and opportunities for participation more accessible.

The LGBTQ+ Steering Committee continues to coordinate broader statewide priorities. NH Connect does not replace local organizations, service providers, or the Steering Committee's work.

Queerlective collaborates with NH Outright and other community partners to translate shared priorities into accessible community programming and infrastructure.

Community feedback gathered through NH Connect can also help inform the broader statewide effort.

## Future affinity gatherings

NH Queer Connection is intended to be the first in a possible family of statewide connection gatherings.

Future examples could include:

- NH BIPOC Connection.
- NH Disability Connection.
- Regional gatherings.
- Other community-defined affinity spaces.
- A separate gathering focused on organizers and organizations.

We want these gatherings to share a recognizable visual language while allowing each community to develop its own personality and identity.

Future affinity communities should participate in developing their own branding and programming.

### Architectural considerations

Avoid hardcoding all functionality specifically for NH Queer Connection if the existing architecture supports a practical reusable approach.

Potential shared configuration could include:

- Program name and URL slug.
- Description.
- Hero copy.
- Logo or wordmark.
- Color palette and theme.
- Registration settings.
- Event schedule.
- Featured guests.
- Recurring programming segments.
- Community feedback and survey settings.
- Contact or submission information.
- Sponsoring organization and partner attribution.
- Public visibility status.

Each future gathering should be able to maintain independent event schedules, registrations, programming, and branding.

Do not publicly announce or create active registration pages for hypothetical future gatherings.

## Long-term vision

Over the next year, we'd love NH Queer Connection to become a dependable place for people to meet one another and learn more about the communities they live in.

We also want to explore additional affinity gatherings, help fund in-person community field trips and outings, and better support collaborative efforts by organizers across New Hampshire.

The immediate priority is helping people make connections through the monthly gatherings and providing somewhere for those relationships to continue developing.

Our larger goal is to build a more connected New Hampshire, with infrastructure that communities can use to support the things they want to create together.
