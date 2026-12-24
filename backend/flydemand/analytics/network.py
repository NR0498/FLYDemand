"""Graph analytics on the real global route network (networkx)."""
from __future__ import annotations

import networkx as nx
import numpy as np
import pandas as pd


def airport_network(routes: pd.DataFrame, airports: pd.DataFrame, seed: int = 42) -> pd.DataFrame:
    g = nx.DiGraph()
    g.add_weighted_edges_from(
        zip(routes["origin"], routes["destination"], routes["n_carriers_total"].clip(lower=1)))
    pr = nx.pagerank(g, weight="weight")
    k = min(600, g.number_of_nodes())
    btw = nx.betweenness_centrality(g, k=k, seed=seed, normalized=True)  # sampled for speed
    out_deg = dict(g.out_degree())
    in_deg = dict(g.in_degree())

    intl = routes[~routes["is_domestic"]]
    intl_dest = intl.groupby("origin")["d_iso2"].nunique()
    countries_reach = routes.groupby("origin")["d_iso2"].nunique()
    df = pd.DataFrame({"iata": list(g.nodes)})
    df["pagerank"] = df["iata"].map(pr)
    df["betweenness"] = df["iata"].map(btw)
    df["destinations"] = df["iata"].map(out_deg)
    df["inbound_routes"] = df["iata"].map(in_deg)
    df["intl_countries_served"] = df["iata"].map(intl_dest).fillna(0).astype(int)
    df["countries_served"] = df["iata"].map(countries_reach).fillna(0).astype(int)
    df = df.merge(airports[["iata", "name", "city", "iso2", "country", "continent", "lat", "lon"]],
                  on="iata", how="left")
    df["hub_score"] = (100 * (0.5 * df["pagerank"].rank(pct=True) + 0.3 * df["betweenness"].rank(pct=True)
                              + 0.2 * df["destinations"].rank(pct=True))).round(1)
    df["global_rank"] = df["pagerank"].rank(ascending=False, method="first").astype(int)
    return df.sort_values("pagerank", ascending=False).reset_index(drop=True)


def country_connectivity(routes: pd.DataFrame, route_carriers: pd.DataFrame,
                         airports: pd.DataFrame) -> pd.DataFrame:
    o_iso = airports.set_index("iata")["iso2"]
    rc = route_carriers.assign(o_iso2=route_carriers["origin"].map(o_iso))
    df = routes.groupby("o_iso2").agg(
        routes=("route", "size"),
        domestic_routes=("is_domestic", "sum"),
        airports=("origin", "nunique"),
        countries_reached=("d_iso2", "nunique"),
        avg_route_km=("distance_km", "mean"),
    )
    df["international_routes"] = df["routes"] - df["domestic_routes"]
    df["airlines"] = rc[rc["active"]].groupby("o_iso2")["carrier"].nunique()
    df["lcc_route_share"] = (rc[rc["active"] & ~rc["codeshare"]].groupby("o_iso2")["is_lcc"].mean())
    df = df.fillna({"airlines": 0, "lcc_route_share": 0}).reset_index().rename(columns={"o_iso2": "iso2"})
    df["connectivity_score"] = (100 * (0.45 * df["countries_reached"].rank(pct=True)
                                       + 0.35 * df["routes"].rank(pct=True)
                                       + 0.20 * df["airlines"].rank(pct=True))).round(1)
    return df.sort_values("connectivity_score", ascending=False).reset_index(drop=True)


def continent_flows(routes: pd.DataFrame) -> pd.DataFrame:
    """Origin-continent -> destination-continent route counts (for chord / sankey charts)."""
    df = routes.groupby(["o_continent", "d_continent"]).agg(
        routes=("route", "size"), carriers=("n_carriers_total", "sum"),
        median_km=("distance_km", "median")).reset_index()
    df["share"] = df["routes"] / df["routes"].sum()
    return df.rename(columns={"o_continent": "from", "d_continent": "to"})


def top_hubs_by_country(net: pd.DataFrame, n: int = 3) -> pd.DataFrame:
    return (net.sort_values("pagerank", ascending=False).groupby("iso2").head(n)
            .sort_values(["iso2", "pagerank"], ascending=[True, False]).reset_index(drop=True))


def degree_distribution(net: pd.DataFrame) -> pd.DataFrame:
    """Scale-free check: log-binned degree distribution."""
    deg = net["destinations"].clip(lower=1)
    bins = np.unique(np.logspace(0, np.log10(deg.max() + 1), 20).astype(int))
    counts, edges = np.histogram(deg, bins=bins)
    return pd.DataFrame({"degree_from": edges[:-1], "degree_to": edges[1:], "airports": counts})
