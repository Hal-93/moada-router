//! MoadaRouter のコア：ルート定義、ファイルベースルーティング、URL マッチング。

pub mod matcher;
pub mod routes;

pub use matcher::{RouteMatch, RouteTree};
pub use routes::{discover_routes, routes_from_names, Route};
