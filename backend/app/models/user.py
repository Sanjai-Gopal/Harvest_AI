"""Users, roles, profiles, organizations and FPO membership."""
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.db.base import Base, TimestampMixin


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True)
    name = Column(String(40), unique=True, nullable=False, index=True)
    label = Column(String(80), nullable=False)
    description = Column(String(255), default="")

    users = relationship("User", back_populates="role")


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    phone = Column(String(20), default="", index=True)
    full_name = Column(String(160), nullable=False)
    password_hash = Column(String(255), nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False, index=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_verified = Column(Boolean, default=False, nullable=False)
    aadhaar_hash = Column(String(64), unique=True, nullable=True, index=True)
    aadhaar_last4 = Column(String(4), default="", nullable=False)
    aadhaar_verified_at = Column(DateTime, nullable=True)
    preferred_language = Column(String(5), default="en", nullable=False)
    avatar_url = Column(String(500), default="")
    last_login_at = Column(DateTime, nullable=True)

    role = relationship("Role", back_populates="users", lazy="joined")
    farmer_profile = relationship(
        "FarmerProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    buyer_profile = relationship(
        "BuyerProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    notifications = relationship(
        "Notification", back_populates="user", cascade="all, delete-orphan"
    )
    owned_organizations = relationship(
        "Organization", back_populates="owner", foreign_keys="Organization.owner_id"
    )

    @property
    def role_name(self) -> str:
        return self.role.name if self.role else ""


class Organization(TimestampMixin, Base):
    __tablename__ = "organizations"

    id = Column(Integer, primary_key=True)
    name = Column(String(200), nullable=False, index=True)
    org_type = Column(String(40), default="fpo", nullable=False)  # fpo|cooperative|company
    registration_number = Column(String(80), default="")
    state = Column(String(80), default="", index=True)
    district = Column(String(80), default="", index=True)
    contact_email = Column(String(255), default="")
    contact_phone = Column(String(20), default="")
    description = Column(Text, default="")
    plan = Column(String(30), default="starter")
    is_verified = Column(Boolean, default=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)

    owner = relationship("User", back_populates="owned_organizations", foreign_keys=[owner_id])
    members = relationship("FPOMember", back_populates="organization", cascade="all, delete-orphan")
    farmers = relationship(
        "FarmerProfile", back_populates="fpo", foreign_keys="FarmerProfile.fpo_id"
    )


class FPOMember(TimestampMixin, Base):
    __tablename__ = "fpo_members"
    __table_args__ = (UniqueConstraint("organization_id", "farmer_id", name="uq_fpo_member"),)

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    farmer_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role_in_fpo = Column(String(60), default="member")
    status = Column(String(30), default="active", nullable=False)

    organization = relationship("Organization", back_populates="members")
    farmer = relationship("User")


class FarmerProfile(TimestampMixin, Base):
    __tablename__ = "farmer_profiles"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    farm_name = Column(String(200), default="")
    village = Column(String(120), default="")
    district = Column(String(80), default="", index=True)
    state = Column(String(80), default="", index=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    land_size_acres = Column(Float, nullable=True)
    primary_crops = Column(String(500), default="")
    farming_type = Column(String(60), default="conventional")
    bio = Column(Text, default="")
    verification_status = Column(String(30), default="unverified")  # unverified|pending|verified|rejected
    verification_note = Column(Text, default="")
    fpo_id = Column(Integer, ForeignKey("organizations.id"), nullable=True, index=True)

    user = relationship("User", back_populates="farmer_profile")
    fpo = relationship("Organization", back_populates="farmers", foreign_keys=[fpo_id])


class BuyerProfile(TimestampMixin, Base):
    __tablename__ = "buyer_profiles"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    business_name = Column(String(200), default="")
    buyer_type = Column(String(40), default="wholesaler")
    gst_number = Column(String(30), default="")
    address = Column(String(300), default="")
    city = Column(String(80), default="", index=True)
    district = Column(String(80), default="", index=True)
    state = Column(String(80), default="", index=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    preferred_crops = Column(String(500), default="")
    monthly_volume_kg = Column(Float, default=0)
    max_price_per_kg = Column(Float, nullable=True)
    delivery_preference = Column(String(40), default="pickup")
    organization_id = Column(Integer, ForeignKey("organizations.id"), nullable=True, index=True)
    verification_status = Column(String(30), default="unverified")  # unverified|pending|verified|rejected
    verification_note = Column(Text, default="")

    user = relationship("User", back_populates="buyer_profile")
    organization = relationship("Organization")
