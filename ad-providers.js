// Only create paused campaigns. Budget changes are restricted to isolated budgets.
const digits = (x) => /^\d{1,30}$/.test(String(x));
function requireOk(x) {
  if (!x) throw Error("Ad operation requires review");
  return x;
}
export function googlePlan(p, customer) {
  const base = "customers/" + customer + "/",
    campaign = base + "campaigns/-2",
    group = base + "adGroups/-3",
    budget = base + "campaignBudgets/-1";
  const op = (key, create) => ({ [key + "Operation"]: { create } });
  const operations = [
    op("campaignBudget", {
      resourceName: budget,
      name: p.label,
      amountMicros: String(p.daily * 10000),
      deliveryMethod: "STANDARD",
      explicitlyShared: false,
    }),
    op("campaign", {
      resourceName: campaign,
      name: p.label,
      status: "PAUSED",
      advertisingChannelType: "SEARCH",
      campaignBudget: budget,
      targetSpend: {},
      networkSettings: {
        targetGoogleSearch: true,
        targetSearchNetwork: false,
        targetContentNetwork: false,
      },
      geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" },
      containsEuPoliticalAdvertising:
        "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
    }),
    op("campaignCriterion", {
      campaign,
      location: { geoTargetConstant: "geoTargetConstants/2356" },
    }),
    op("adGroup", {
      resourceName: group,
      name: p.label,
      campaign,
      status: "ENABLED",
      type: "SEARCH_STANDARD",
      ...(p.list
        ? {
            targetingSetting: {
              targetRestrictions: [
                { targetingDimension: "AUDIENCE", bidOnly: false },
              ],
            },
          }
        : {}),
    }),
    ...p.keywords.map((text) =>
      op("adGroupCriterion", {
        adGroup: group,
        status: "ENABLED",
        keyword: { text, matchType: "PHRASE" },
      }),
    ),
    op("adGroupAd", {
      adGroup: group,
      status: "ENABLED",
      ad: {
        finalUrls: [p.url],
        responsiveSearchAd: {
          headlines: p.titles.map((text) => ({ text })),
          descriptions: p.descriptions.map((text) => ({ text })),
        },
      },
    }),
  ];
  if (p.list)
    operations.push(
      op("adGroupCriterion", {
        adGroup: group,
        status: "ENABLED",
        userList: { userList: base + "userLists/" + p.list },
      }),
    );
  return operations;
}
export function advertiser(options, link, p, valid) {
  const send = async (url, body, headers = {}) => {
    requireOk(valid());
    const response = await (options.socialFetch || fetch)(url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + link.access, ...headers },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    requireOk(response.ok);
    const x = await response.json();
    requireOk(x && !x.error && !x.partialFailureError);
    return x;
  };
  const cfg = options.social.google,
    customer = link.ads;
  requireOk(digits(customer));
  const google = (path, body) =>
    send(
      "https://googleads.googleapis.com/v26/customers/" + customer + "/" + path,
      JSON.stringify(body),
      {
        "Content-Type": "application/json",
        "developer-token": cfg.developerToken,
        ...(cfg.manager ? { "login-customer-id": String(cfg.manager) } : {}),
      },
    );
  const graph = (path, data) =>
    send(
      "https://graph.facebook.com/v27.0/" + path,
      data ? new URLSearchParams(data) : undefined,
    );
  async function create() {
    if (p.network === "Google") {
      const result = await google("googleAds:mutate", {
        mutateOperations: googlePlan(p, customer),
        partialFailure: false,
      });
      function id(kind, resource) {
        const name = result.mutateOperationResponses.find((x) => x[kind])?.[
          kind
        ]?.resourceName;
        const prefix = "customers/" + customer + "/" + resource + "/";
        requireOk(
          name?.startsWith(prefix) && digits(name.slice(prefix.length)),
        );
        return name.slice(prefix.length);
      }
      const campaign = id("campaignResult", "campaigns");
      return {
        campaign,
        external: campaign,
        budget: id("campaignBudgetResult", "campaignBudgets"),
      };
    }
    const add = async (path, data) => {
      const r = await graph("act_" + customer + "/" + path, {
        name: p.label,
        status: "PAUSED",
        ...data,
      });
      requireOk(digits(r.id));
      return String(r.id);
    };
    const campaign = await add("campaigns", {
      objective: "OUTCOME_TRAFFIC",
      special_ad_categories: '["HOUSING"]',
      special_ad_category_country: '["IN"]',
      is_adset_budget_sharing_enabled: "false",
    });
    const targeting = {
      geo_locations: { countries: ["IN"] },
      targeting_automation: { advantage_audience: 0 },
      ...(p.list ? { custom_audiences: [{ id: p.list }] } : {}),
    };
    const budget = await add("adsets", {
      campaign_id: campaign,
      daily_budget: p.daily,
      billing_event: "IMPRESSIONS",
      optimization_goal: "LINK_CLICKS",
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      destination_type: "WEBSITE",
      targeting: JSON.stringify(targeting),
    });
    const external = await add("ads", {
      adset_id: budget,
      creative: JSON.stringify({ creative_id: p.creative }),
    });
    return { campaign, budget, external };
  }
  async function reduce(amount) {
    const { campaign, budget } = p.remote;
    requireOk(
      digits(budget) &&
        digits(campaign) &&
        Number.isSafeInteger(amount) &&
        amount >= Math.ceil(p.daily * 0.9) &&
        amount < p.daily &&
        amount >= p.floor,
    );
    if (p.network === "Meta") {
      const old = await graph(
        budget + "?fields=account_id,campaign_id,daily_budget",
      );
      requireOk(
        old.account_id === customer &&
          old.campaign_id === campaign &&
          Number(old.daily_budget) === p.daily,
      );
      requireOk((await graph(budget, { daily_budget: amount })).success);
    } else {
      const resourceName =
        "customers/" + customer + "/campaignBudgets/" + budget;
      const result = await google("googleAds:search", {
        query:
          "SELECT campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.reference_count FROM campaign WHERE campaign.id = " +
          campaign,
      });
      const old = result.results?.[0]?.campaignBudget;
      requireOk(
        old?.resourceName === resourceName &&
          !old.explicitlyShared &&
          Number(old.referenceCount) === 1 &&
          Number(old.amountMicros) === p.daily * 10000,
      );
      const out = await google("campaignBudgets:mutate", {
        operations: [
          {
            update: { resourceName, amountMicros: String(amount * 10000) },
            updateMask: "amountMicros",
          },
        ],
      });
      requireOk(out.results?.[0]?.resourceName === resourceName);
    }
  }
  return { create, reduce };
}
export async function reportMessage(transport, config, text) {
  const r = config.performanceReport;
  const res = await transport(
    "https://graph.facebook.com/" +
      config.version +
      "/" +
      config.waNumber +
      "/messages",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.waToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: r.phone,
        type: "template",
        template: {
          name: r.template,
          language: { code: r.language },
          components: [{ type: "body", parameters: [{ type: "text", text }] }],
        },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    },
  );
  requireOk(res.ok && (await res.json()).messages?.[0]?.id);
}
