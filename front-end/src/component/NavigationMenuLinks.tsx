import { NavLink } from 'react-router'
import { menuItems } from '../router/paths'

export default function NavigationMenuLinks() {
  return menuItems.map(({ to, label }) => <NavLink key={to} to={to}>{label}</NavLink>)
}
