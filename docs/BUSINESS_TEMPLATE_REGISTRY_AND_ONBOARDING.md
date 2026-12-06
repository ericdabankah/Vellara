# VELLARA Business Template Registry

This registry defines the six approved initial business categories. Stable keys are stored in `business_profiles.business_type`; each organization receives one matching `organization_modules.module_key` assignment during workspace creation.

| Business category | Business type key | Module key | Desk focus |
|---|---|---|---|
| Hotel / Hospitality | `hotel` | `hospitality` | Properties, rooms, guests, reservations, check-in/out, folios and receipts |
| Real Estate | `real_estate` | `real_estate` | Listings, units, enquiries, clients, viewings and offers |
| Restaurant / Food Service | `restaurant` | `restaurant` | Tables, menus, orders, reservations, customers and kitchen flow |
| Retail / Shops | `retail` | `retail` | Products, variants, inventory, orders, customers and sales |
| Beauty / Salon | `beauty` | `beauty` | Services, stylists, appointments, clients and resources |
| Appointment-based Services | `appointments` | `appointments` | Service types, providers, availability, appointments and clients |

## Registry contract

The frontend registry is `frontend/src/business-template-registry.ts`. Each template declares:

- stable key and database module key;
- customer-facing label and short label;
- description;
- launch state (`live`, `foundation`, or `planned`);
- navigation items;
- core business records;
- operational workflows;
- AI receptionist skills.

A template's launch state is a release gate, not an entitlement. Subscription plans never change the business type or unlock another vertical's workflow.

## Onboarding

1. User creates an account and confirms their email.
2. User chooses one of the six business categories and enters their business name.
3. User selects an available subscription plan from the live catalogue.
4. On authenticated workspace provisioning, the database validates the business type and creates the organization, business profile, owner membership and matching module assignment in one transaction.
5. The Desk resolves the active organization, its business profile and assigned template.
6. Only templates marked live are routed into operational Desk screens. Other categories receive a clear workspace-preparation page rather than being incorrectly shown the Hospitality Desk.


## Workspace provisioning guarantees

The database migration `20261206195250_business_onboarding_receptionist_knowledge.sql` extends the atomic `create_organization` operation. A newly provisioned workspace receives:

- the organization and canonical business name;
- the business profile and selected business type;
- the owner membership;
- the matching industry module assignment;
- one draft AI receptionist, with the business name, business type, timezone and a safe starter greeting in its configuration.

The receptionist remains in `draft` state until the owner has reviewed its settings, supplied business knowledge and connected a supported channel. Existing workspaces are not automatically seeded by this migration.

## Persistent receptionist knowledge

The same migration introduces `public.receptionist_knowledge_entries`, with organization scoping, optional property scoping, category, title, body, source metadata, tags, active state and a full-text search index. RLS permits workspace members to read entries within their access and limits changes to owners/managers (including property-level owner/manager access). The Owner Desk now exposes a Knowledge base workspace for owners/managers to add, edit, archive and test retrieval of verified facts. The `receptionist-knowledge-context` Edge Function authenticates the caller, queries through the caller's JWT/RLS scope, and returns a bounded set of matching workspace/property facts plus a strict no-invention instruction. This is the retrieval/context stage only. Model-generated responses and live voice/WhatsApp channel orchestration still require a configured LLM provider and channel integration.

## Signup identity contract

Signup stores the submitted business name as `business_name` metadata, separate from a person's `full_name`. After email confirmation and sign-in, the authenticated workspace bootstrap validates one of the six registered business types and passes the business name and type into the atomic database provisioning function.

## Current rollout gate

- Hospitality: live operational Desk.
- Real Estate: foundation exists; full independent Desk and workflow verification still required.
- Restaurant, Retail, Beauty, Appointment-based Services: registry and tenant provisioning foundations are present; their operational modules are not yet complete.

This is deliberately honest. The six categories are selectable and provisionable, but a category must not be advertised as fully operational until its screens, database workflows, RLS, AI actions and end-to-end tests are complete.

## Shared engine responsibilities

Authentication, organizations, staff membership, tenant isolation, AI/receptionist infrastructure, billing, entitlement checks, notifications, audit events, shared integrations and common workspace settings.

## Template responsibilities

Template-specific navigation, records, terminology, business rules, operational actions, reports and AI receptionist knowledge/actions. Similar-looking concepts are not forced into one generic data model when their business rules differ.
