import { SELF } from "cloudflare:test";
import { expect, it } from "vite-plus/test";
import { http, HttpResponse } from "msw";
import { network } from "./helpers/network";

it("returns a healthy VELLARA API response", async () => {
	const response = await SELF.fetch("https://vellara.test/health");

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		status: "ok",
		service: "vellara-api",
		version: "v1",
	});
});

it("rejects protected requests without a bearer token", async () => {
	const response = await SELF.fetch("https://vellara.test/v1/me");

	expect(response.status).toBe(401);

	const body = (await response.json()) as {
		error: { code: string };
	};

	expect(body.error.code).toBe("UNAUTHORIZED");
});

it("rejects requests from unapproved origins", async () => {
	const response = await SELF.fetch("https://vellara.test/health", {
		headers: {
			Origin: "https://unapproved.example",
		},
	});

	expect(response.status).toBe(403);
});

it("allows CORS preflight from the configured local frontend", async () => {
	const response = await SELF.fetch("https://vellara.test/v1/me", {
		method: "OPTIONS",
		headers: {
			Origin: "http://localhost:5173",
			"Access-Control-Request-Method": "GET",
		},
	});

	expect(response.status).toBe(204);
	expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
});

it("authenticates a user and retrieves their profile", async () => {
	const userId = "123e4567-e89b-42d3-a456-426614174000";
	const accessToken = "test-access-token";

	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", ({ request }) => {
			expect(request.headers.get("authorization")).toBe(`Bearer ${accessToken}`);

			return HttpResponse.json({
				id: userId,
				email: "test@example.com",
				phone: null,
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/profiles", ({ request }) => {
			expect(request.headers.get("authorization")).toBe(`Bearer ${accessToken}`);

			return HttpResponse.json([
				{
					id: userId,
					display_name: "Test User",
					phone_e164: null,
					avatar_path: null,
				},
			]);
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	expect(response.status).toBe(200);

	expect(await response.json()).toEqual({
		user: {
			id: userId,
			email: "test@example.com",
			phone: null,
		},
		profile: {
			id: userId,
			display_name: "Test User",
			phone_e164: null,
			avatar_path: null,
		},
	});
});
it("rejects an invalid or expired access token", async () => {
	const accessToken = "invalid-test-token";

	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({ message: "Invalid JWT" }, { status: 401 });
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	expect(response.status).toBe(401);

	const body = (await response.json()) as {
		error: { code: string };
	};

	expect(body.error.code).toBe("UNAUTHORIZED");
});
it("returns a safe upstream error when Supabase Auth fails", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({ message: "Internal database failure" }, { status: 500 });
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
	expect(body.error.message).toBe("Identity verification is temporarily unavailable.");

	expect(body.error.message).not.toContain("Internal database failure");
});
it("handles Supabase Auth network failures safely", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.error();
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
});
it("returns a safe upstream error when profile retrieval fails", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/profiles", () => {
			return HttpResponse.json({ message: "Internal database failure" }, { status: 500 });
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
	expect(body.error.message).toBe("The data service could not complete the request.");

	expect(body.error.message).not.toContain("Internal database failure");
});
it("handles profile service network failures safely", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/profiles", () => {
			return HttpResponse.error();
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
	expect(body.error.message).toBe("The data service is temporarily unavailable.");
});
it("rejects profile access when Supabase denies permission", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/profiles", () => {
			return HttpResponse.json({ message: "Permission denied" }, { status: 403 });
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(403);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("FORBIDDEN");
	expect(body.error.message).toBe("You are not permitted to access this resource.");

	expect(body.error.message).not.toContain("Permission denied");
});
it("returns a null profile when no profile row exists", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/profiles", () => {
			return HttpResponse.json([]);
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(200);

	const body = (await response.json()) as {
		user: { id: string; email: string };
		profile: unknown;
	};

	expect(body.user.id).toBe("123e4567-e89b-42d3-a456-426614174000");
	expect(body.user.email).toBe("test@example.com");
	expect(body.profile).toBeNull();
});
it("rejects an Auth response without a user ID", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/me", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(401);

	const body = (await response.json()) as {
		error: { code: string };
	};

	expect(body.error.code).toBe("UNAUTHORIZED");
});
it("returns the authenticated user's active organizations", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get(
			"https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/organization_memberships",
			({ request }) => {
				const url = new URL(request.url);

				expect(url.searchParams.get("user_id")).toBe("eq.123e4567-e89b-42d3-a456-426614174000");
				expect(url.searchParams.get("status")).toBe("eq.active");
				expect(url.searchParams.get("order")).toBe("created_at.asc");
				expect(request.headers.get("Authorization")).toBe("Bearer test-access-token");

				return HttpResponse.json([
					{
						organization_id: "223e4567-e89b-42d3-a456-426614174000",
						role: "owner",
						status: "active",
						organizations: {
							id: "223e4567-e89b-42d3-a456-426614174000",
							name: "Test Hotel",
							status: "active",
							business_profiles: {
								display_name: "Test Hotel",
								business_type: "hotel",
								timezone: "Africa/Accra",
								currency: "GHS",
							},
						},
					},
				]);
			},
		),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(200);

	const body = (await response.json()) as {
		organizations: Array<{
			organization_id: string;
			role: string;
			status: string;
			organizations: {
				name: string;
				business_profiles: {
					business_type: string;
					currency: string;
				};
			};
		}>;
	};

	expect(body.organizations).toHaveLength(1);
	expect(body.organizations[0].role).toBe("owner");
	expect(body.organizations[0].status).toBe("active");
	expect(body.organizations[0].organizations.name).toBe("Test Hotel");
	expect(body.organizations[0].organizations.business_profiles.business_type).toBe("hotel");
	expect(body.organizations[0].organizations.business_profiles.currency).toBe("GHS");
});
it("returns an empty organization list when the user has no active memberships", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/organization_memberships", () => {
			return HttpResponse.json([]);
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(200);

	const body = (await response.json()) as {
		organizations: unknown[];
	};

	expect(body.organizations).toEqual([]);
});
it("returns a safe upstream error when organization retrieval fails", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/organization_memberships", () => {
			return HttpResponse.json(
				{ message: "Internal organization database failure" },
				{ status: 500 },
			);
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		headers: {
			Authorization: "Bearer test-access-token",
		},
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
	expect(body.error.message).toBe("The data service could not complete the request.");
	expect(body.error.message).not.toContain("Internal organization database failure");
});
it("creates an organization and returns its ID", async () => {
	const userId = "123e4567-e89b-42d3-a456-426614174000";
	const accessToken = "test-access-token";
	const organizationId = "223e4567-e89b-42d3-a456-426614174000";

	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", ({ request }) => {
			expect(request.headers.get("authorization")).toBe(`Bearer ${accessToken}`);

			return HttpResponse.json({
				id: userId,
				email: "test@example.com",
			});
		}),

		http.post(
			"https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/rpc/create_organization",
			async ({ request }) => {
				expect(request.headers.get("authorization")).toBe(`Bearer ${accessToken}`);

				expect(await request.json()).toEqual({
					p_name: "Test Hotel",
					p_business_type: "hotel",
					p_timezone: "Africa/Accra",
					p_currency: "GHS",
				});

				return HttpResponse.json(organizationId);
			},
		),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${accessToken}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "hotel",
		}),
	});

	expect(response.status).toBe(201);

	expect(await response.json()).toEqual({
		organization_id: organizationId,
	});
});
it("rejects an invalid business type before calling Supabase RPC", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "restaurant",
		}),
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Business type must be hotel, real_estate, or other.");
});
it("rejects organization creation when the name is missing", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			business_type: "hotel",
		}),
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Business name must be between 2 and 120 characters.");
});
it("returns a safe upstream error when organization creation fails", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.post("https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/rpc/create_organization", () => {
			return HttpResponse.json({ message: "Internal database failure" }, { status: 500 });
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "hotel",
		}),
	});

	expect(response.status).toBe(502);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("UPSTREAM_ERROR");
	expect(body.error.message).toBe("The data service could not complete the request.");
	expect(body.error.message).not.toContain("Internal database failure");
});
it("rejects organization creation without a JSON content type", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "hotel",
		}),
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Content-Type must be application/json.");
});
it("rejects malformed JSON when creating an organization", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: "{",
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Request body must be valid JSON.");
});
it("rejects organization creation with an invalid currency", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "hotel",
			currency: "GH",
		}),
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Currency must be a three-letter code.");
});
it("rejects organization creation with an invalid timezone", async () => {
	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-access-token",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "Test Hotel",
			business_type: "hotel",
			timezone: "",
		}),
	});

	expect(response.status).toBe(400);

	const body = (await response.json()) as {
		error: { code: string; message: string };
	};

	expect(body.error.code).toBe("VALIDATION_ERROR");
	expect(body.error.message).toBe("Timezone must be between 1 and 80 characters.");
});
it("normalizes organization details before calling Supabase RPC", async () => {
	const accessToken = "test-access-token";
	const organizationId = "223e4567-e89b-42d3-a456-426614174000";

	network.use(
		http.get("https://iztktfglrvdpnwtvefdw.supabase.co/auth/v1/user", () => {
			return HttpResponse.json({
				id: "123e4567-e89b-42d3-a456-426614174000",
				email: "test@example.com",
			});
		}),

		http.post(
			"https://iztktfglrvdpnwtvefdw.supabase.co/rest/v1/rpc/create_organization",
			async ({ request }) => {
				expect(await request.json()).toEqual({
					p_name: "Test Hotel",
					p_business_type: "hotel",
					p_timezone: "Africa/Accra",
					p_currency: "GHS",
				});

				return HttpResponse.json(organizationId);
			},
		),
	);

	const response = await SELF.fetch("https://vellara.test/v1/organizations", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${accessToken}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: "  Test Hotel  ",
			business_type: " HOTEL ",
			timezone: " Africa/Accra ",
			currency: "ghs",
		}),
	});

	expect(response.status).toBe(201);
	expect(await response.json()).toEqual({
		organization_id: organizationId,
	});
});
